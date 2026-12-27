import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type {
  DocComponentEventRecord,
  DocComponentPropertyRecord,
} from "../../snapshot/records";
import { DocsBuildError } from "../../generator/diagnostics";
import type { DocsBuildContext } from "../DocsBuildTarget";
import type { AngularBuildHost } from "./angular-build-host";
import {
  CODE_IDENTIFIER_PATTERN,
  escapeHtml,
  explicitRelative,
  isInside,
  pascal,
  safeName,
} from "./angular-build-utils";

/**
 * @description Generates the scaffold's preview registry and synthetic preview components.
 * @summary Walks the snapshot's components and, for each one, resolves its source file: when the
 * component is standalone and imports `@angular/core`, the registry lazy-loads the real exported
 * component class; otherwise it writes a synthetic preview component (`<Name>SyntheticPreview`)
 * from the component's documented properties and events and imports it statically. Writes
 * `preview-registry.ts` exporting `DOCS_PREVIEWS`, a map from component uid, preview uid, and
 * preview entry keys to loader functions for non-Storybook previews.
 * @param {AngularBuildHost} host - Shared host used to read the snapshot and write files.
 * @param {DocsBuildContext} context - The active build context used to resolve source files.
 * @param {string} appSourceDir - The app's `src/app` directory where the registry is written.
 * @param {string} previewDirectory - Directory receiving generated synthetic preview modules.
 * @returns {Promise<void>} Resolves when the registry and synthetic previews are written.
 * @function writePreviewModules
 * @category Build
 * @memberOf module:docaf.build
 */
export async function writePreviewModules(
  host: AngularBuildHost,
  context: DocsBuildContext,
  appSourceDir: string,
  previewDirectory: string
): Promise<void> {
  const snapshot = await host.readSnapshot(context);
  const components = snapshot.tables.components;
  const properties = snapshot.tables.componentProperties;
  const events = snapshot.tables.componentEvents;
  const previews = snapshot.tables.componentPreviews;
  const loaders = new Map<string, string>();
  const imports: string[] = [];

  for (const component of components) {
    const sourcePath = await componentSource(
      host,
      context,
      component.sourceFile
    );
    const componentSourceText = sourcePath
      ? await fs.readFile(sourcePath, "utf8")
      : undefined;
    const real =
      component.standalone !== false &&
      componentSourceText !== undefined &&
      /from\s+["']@angular\/core["']/.test(componentSourceText);
    let loader: string;
    if (real && component.exportName) {
      const relative = explicitRelative(appSourceDir, sourcePath as string);
      loader = `() => import(${JSON.stringify(relative)}).then((module) => module[${JSON.stringify(
        component.exportName
      )}])`;
    } else {
      const moduleName = `${pascal(component.name)}SyntheticPreview`;
      const fileName = `${safeName(component.name).toLowerCase() || "docs"}.preview.ts`;
      const componentProperties = properties.filter(
        (property) => property.componentUid === component.uid
      );
      const componentEvents = events.filter(
        (event) => event.componentUid === component.uid
      );
      await host.write(
        path.join(previewDirectory, fileName),
        syntheticPreview(
          moduleName,
          component.name,
          component.selector,
          componentProperties,
          componentEvents
        )
      );
      imports.push(
        `import { ${moduleName} } from "./previews/${fileName.replace(
          /\.ts$/,
          ""
        )}";`
      );
      loader = `() => Promise.resolve(${moduleName})`;
    }
    loaders.set(component.uid, loader);
    const componentPreviews = previews.filter(
      (preview) => preview.componentUid === component.uid
    );
    for (const preview of componentPreviews) {
      if (preview.kind === "storybook") continue;
      for (const key of [preview.entry, preview.uid]) {
        if (key) loaders.set(key, loader);
      }
    }
  }

  const lines = [
    ...imports,
    "",
    "export const DOCS_PREVIEWS: Record<string, () => Promise<unknown>> = {",
    ...[...loaders.entries()].map(
      ([key, loader]) => `  ${JSON.stringify(key)}: ${loader},`
    ),
    "};",
    "",
  ];
  await host.write(
    path.join(appSourceDir, "preview-registry.ts"),
    lines.join("\n")
  );
}

/**
 * @description Resolves a documented component's source file within the project or package roots.
 * @summary Tries the source path resolved against the project root and the docaf package root,
 * keeping only candidates contained inside either root. When neither exists, searches the
 * project tree for a file whose path ends with the normalized relative source path (skipping
 * `node_modules`, `.git`, `lib`, `dist`, `coverage`, and the Angular scaffold), returning it only
 * when it remains inside the project root.
 * @param {AngularBuildHost} host - Shared host providing the package root.
 * @param {DocsBuildContext} context - The active build context providing the project root.
 * @param {string | undefined} sourceFile - The component's recorded source path.
 * @returns {Promise<string | undefined>} The resolved absolute source path, or `undefined`.
 * @function componentSource
 * @category Build
 * @memberOf module:docaf.build
 */
export async function componentSource(
  host: AngularBuildHost,
  context: DocsBuildContext,
  sourceFile: string | undefined
): Promise<string | undefined> {
  if (!sourceFile) return undefined;
  const candidates = [
    path.resolve(context.projectRoot, sourceFile),
    path.resolve(host.packageRoot, sourceFile),
  ].filter(
    (candidate) =>
      isInside(context.projectRoot, candidate) ||
      isInside(host.packageRoot, candidate)
  );
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  const found = await searchForFile(context.projectRoot, sourceFile);
  if (!found) return undefined;
  return isInside(context.projectRoot, found) ? found : undefined;
}

/**
 * @description Recursively searches a directory tree for a file matching a source path suffix.
 * @summary Walks `root` depth-first, skipping build and dependency directories, and returns the
 * first file whose forward-slash path ends with the normalized `sourceFile` value. Unreadable
 * directories are ignored.
 * @param {string} root - Directory to search.
 * @param {string} sourceFile - Relative source path whose suffix must match.
 * @returns {Promise<string | undefined>} The matching absolute path, or `undefined` when none is
 * found.
 * @function searchForFile
 * @category Build
 * @memberOf module:docaf.build
 */
async function searchForFile(
  root: string,
  sourceFile: string
): Promise<string | undefined> {
  const normalized = sourceFile.split(path.sep).join("/");
  const target = path.basename(normalized);
  const skip = new Set([
    "node_modules",
    ".git",
    "lib",
    "dist",
    "coverage",
    ".docaf-angular-app",
  ]);
  const visit = async (directory: string): Promise<string | undefined> => {
    let entries;
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch {
      return undefined;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (skip.has(entry.name)) continue;
        const found = await visit(path.join(directory, entry.name));
        if (found) return found;
      } else if (entry.name === target) {
        const candidate = path.join(directory, entry.name);
        if (candidate.split(path.sep).join("/").endsWith(normalized))
          return candidate;
      }
    }
    return undefined;
  };
  return visit(root);
}

/**
 * @description Generates a standalone Angular synthetic preview component from a documented contract.
 * @summary Rejects property or event names that are not valid code identifiers with a
 * {@link DocsBuildError} carrying code `DOCS_PREVIEW_IDENTIFIER`. Otherwise emits a standalone
 * `@Component` whose inline template renders the component name, each `@Input` value and
 * `@Output` emit button, and a synthetic-preview note, with inputs aliased from the documented
 * property metadata and outputs backed by `EventEmitter`s.
 * @param {string} className - TypeScript class name for the generated component.
 * @param {string} componentName - Human-readable component name shown in the template.
 * @param {string | undefined} selector - CSS selector; defaults to `docs-preview-<name>`.
 * @param {DocComponentPropertyRecord[]} properties - Input properties to render.
 * @param {DocComponentEventRecord[]} events - Output events to expose.
 * @returns {string} The generated TypeScript module source.
 * @throws {DocsBuildError} When a property or event name is not a valid identifier.
 * @function syntheticPreview
 * @category Build
 * @memberOf module:docaf.build
 */
export function syntheticPreview(
  className: string,
  componentName: string,
  selector: string | undefined,
  properties: DocComponentPropertyRecord[],
  events: DocComponentEventRecord[]
): string {
  const invalidNames = [
    ...properties.map((property) => property.name),
    ...events.map((event) => event.name),
  ].filter((name) => !CODE_IDENTIFIER_PATTERN.test(name));
  if (invalidNames.length) {
    throw new DocsBuildError([
      {
        severity: "error",
        code: "DOCS_PREVIEW_IDENTIFIER",
        message: `Synthetic preview generation refused non-identifier property or event names: ${invalidNames
          .map((name) => JSON.stringify(name))
          .join(
            ", "
          )}. Property and event names must match ^[_$A-Za-z][_$A-Za-z0-9]*$/.`,
      },
    ]);
  }
  const lines = [
    `import { Component, EventEmitter, Input, Output } from "@angular/core";`,
    "",
    "@Component({",
    `  selector: ${JSON.stringify(selector ?? `docs-preview-${safeName(componentName).toLowerCase()}`)},`,
    "  standalone: true,",
    "  template: `",
    `    <div class="docs-synthetic-preview">`,
    `      <p class="docs-synthetic-title">${JSON.stringify(componentName)}</p>`,
    ...properties.map(
      (property) =>
        `      <p class="docs-synthetic-property"><span>${escapeHtml(
          property.name
        )}</span>: {{ ${property.name} }}</p>`
    ),
    ...events.map(
      (event) =>
        `      <button type="button" (click)="${event.name}.emit({})">Emit ${escapeHtml(
          event.name
        )}</button>`
    ),
    `      <p class="docs-synthetic-note">Synthetic Angular preview generated from the documented component contract.</p>`,
    `    </div>`,
    "  `,",
    "})",
    `export class ${className} {`,
    ...properties.map((property) =>
      property.alias
        ? `  @Input(${JSON.stringify(property.alias)}) ${property.name}: any;`
        : `  @Input() ${property.name}: any;`
    ),
    ...events.map(
      (event) => `  @Output() ${event.name} = new EventEmitter<any>();`
    ),
    "}",
    "",
  ];
  return lines.join("\n");
}
