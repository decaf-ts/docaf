import fs from "node:fs";
import path from "node:path";
import {
  PLUGIN_CAPABILITIES,
  PLUGIN_ID_PATTERN,
  type PluginCapability,
} from "@decaf-ts/ui-decorators/plugin";
import { DocsBuildError } from "../generator/diagnostics";
import {
  resolveHostPluginVersions,
  type HostPluginVersions,
} from "./peer";

/**
 * @description Input options for {@link scaffoldPlugin}.
 * @summary Describes the plugin to generate and where to write it: the project root, the required
 * plugin id, and optional overrides for the package name, target directory, human title, manifest
 * capabilities, and allowlist/overwrite behavior. `docafPackageRoot` lets the caller point host
 * version discovery at a specific docaf installation instead of the project root.
 * @interface ScaffoldPluginOptions
 * @memberOf module:docaf
 */
export interface ScaffoldPluginOptions {
  /** Project root used to resolve the default target directory and the project allowlist. */
  root: string;
  /** Plugin id; must match `PLUGIN_ID_PATTERN` (lowercase slug) and drives the derived class and selector names. */
  id: string;
  /** npm package name for the generated manifest (default: `docaf-plugin-<id>`). */
  name?: string;
  /** Target directory; a relative path resolves against `root` (default: `<root>/plugins/<id>`). */
  directory?: string;
  /** Human-readable title used in the generated page, panel, locale, and README (default: the title-cased id). */
  title?: string;
  /** Manifest capabilities to declare (default: every entry of `DEFAULT_CAPABILITIES` when omitted or empty). */
  capabilities?: readonly string[];
  /** When true, add the generated package name to the project `package.json` `docaf.plugins` allowlist. */
  allowlist?: boolean;
  /** When true, scaffold into a non-empty target directory; otherwise a non-empty directory is an error. */
  force?: boolean;
  /** docaf package root used to resolve host versions for the generated peer ranges (default: `root`). */
  docafPackageRoot?: string;
}

/**
 * @description Outcome of a successful {@link scaffoldPlugin} run.
 * @summary Reports where the plugin was written and what it produced, so callers such as the
 * `plugin create` command can print accurate next-step guidance.
 * @interface ScaffoldPluginResult
 * @memberOf module:docaf
 */
export interface ScaffoldPluginResult {
  /** Absolute directory the plugin files were written to. */
  directory: string;
  /** npm package name written into the generated manifest. */
  packageName: string;
  /** Validated plugin id used to derive the generated declarations. */
  pluginId: string;
  /** Relative paths of the generated files, in creation order. */
  files: string[];
  /** Whether the package name was appended to the project `docaf.plugins` allowlist. */
  allowlisted: boolean;
}

const DEFAULT_CAPABILITIES: PluginCapability[] = [
  "panels",
  "pages",
  "theme",
  "i18n",
  "generator",
  "docs",
];

function scaffoldFailure(code: string, message: string): DocsBuildError {
  return new DocsBuildError([{ severity: "error", code, message }]);
}

function words(id: string): string[] {
  return id
    .split(/[._-]+/)
    .filter((part) => part.length)
    .map((part) => part.toLowerCase());
}

function pascalCase(id: string): string {
  return words(id)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function titleCase(id: string): string {
  return words(id)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function selectorBase(id: string): string {
  return `docaf-${id.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`;
}

function cssBase(id: string): string {
  return `docaf-${id.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}`;
}

function localeKey(id: string): string {
  return `${id.replace(/[^a-zA-Z0-9]+/g, "_").toUpperCase()}_TITLE`;
}

function caretFromVersion(
  version: string | undefined,
  fallback: string
): string {
  if (!version) return fallback;
  const match = /^v?(\d+)\.(\d+)/.exec(version);
  if (!match) return fallback;
  return `^${match[1]}.${match[2]}.0`;
}

function scaffoldPeerDependencies(
  versions: HostPluginVersions
): Record<string, string> {
  return {
    "@angular/core": caretFromVersion(versions.angular, "^21.0.0"),
    "@decaf-ts/ui-decorators": caretFromVersion(
      versions.uiDecorators,
      "^1.0.0"
    ),
    "@decaf-ts/integrations": caretFromVersion(
      versions.integrations,
      "^1.0.0"
    ),
  };
}

function normalizeCapabilities(
  capabilities: readonly string[] | undefined,
  id: string
): PluginCapability[] {
  if (!capabilities || !capabilities.length) return [...DEFAULT_CAPABILITIES];
  const supported = new Set<string>(PLUGIN_CAPABILITIES);
  const seen = new Set<string>();
  const result: PluginCapability[] = [];
  for (const capability of capabilities) {
    if (!supported.has(capability)) {
      throw scaffoldFailure(
        "DOCAF_PLUGIN_SCAFFOLD_CAPABILITY_INVALID",
        `Capability "${capability}" is not supported for plugin "${id}". Supported capabilities: ${PLUGIN_CAPABILITIES.join(", ")}.`
      );
    }
    if (seen.has(capability)) continue;
    seen.add(capability);
    result.push(capability as PluginCapability);
  }
  return result;
}

function assertPluginId(id: string): string {
  const trimmed = typeof id === "string" ? id.trim() : "";
  if (!PLUGIN_ID_PATTERN.test(trimmed)) {
    throw scaffoldFailure(
      "DOCAF_PLUGIN_SCAFFOLD_ID_INVALID",
      `Plugin id "${id}" is invalid: it must match ${PLUGIN_ID_PATTERN} (lowercase letters, digits, ".", "_" or "-", starting with a letter or digit).`
    );
  }
  return trimmed;
}

function packageManifest(
  packageName: string,
  id: string,
  capabilities: PluginCapability[],
  peers: Record<string, string>
): string {
  return `${JSON.stringify(
    {
      name: packageName,
      version: "0.1.0",
      private: false,
      type: "module",
      main: "./index.ts",
      exports: {
        ".": "./index.ts",
      },
      files: ["index.ts", "assets", "README.md"],
      peerDependencies: peers,
      decaf: {
        plugin: {
          apiVersion: 2,
          id,
          capabilities,
          entry: "./index.ts",
        },
      },
    },
    null,
    2
  )}\n`;
}

function entryModule(
  id: string,
  title: string,
  packageName: string
): string {
  const pascal = pascalCase(id);
  const selector = selectorBase(id);
  const css = cssBase(id);
  return [
    'import { Component } from "@angular/core";',
    'import { definePlugin } from "@decaf-ts/integrations/plugins/sdk";',
    "import {",
    "  generator,",
    "  locale,",
    "  page,",
    "  panel,",
    "  theme,",
    '} from "@decaf-ts/ui-decorators/plugin";',
    "",
    "@panel({",
    `  id: "${id}.panel",`,
    '  slot: "docs.header",',
    `  title: "${title} panel",`,
    "  order: 100,",
    "})",
    "@Component({",
    `  selector: "${selector}-panel",`,
    "  standalone: true,",
    "  template: `",
    `    <aside class="${css}-panel">`,
    `      <strong class="${css}-panel-title">${title} panel</strong>`,
    `      <span class="${css}-panel-body">This panel is contributed by the ${packageName} plugin.</span>`,
    "    </aside>",
    "  `,",
    "})",
    `export class ${pascal}PanelComponent {}`,
    "",
    "@page({",
    `  id: "${id}.page",`,
    `  path: "plugins/${id}",`,
    `  title: "${title} page",`,
    "})",
    "@Component({",
    `  selector: "${selector}-page",`,
    "  standalone: true,",
    "  template: `",
    `    <main class="${css}-page">`,
    `      <h1 class="${css}-page-heading">${title} page</h1>`,
    `      <p class="${css}-page-body">This page is contributed by the ${packageName} plugin.</p>`,
    "    </main>",
    "  `,",
    "})",
    `export class ${pascal}PageComponent {}`,
    "",
    "@theme({",
    `  id: "${id}.theme",`,
    `  name: "${id}",`,
    `  stylesheets: ["./assets/${id}.css"],`,
    "})",
    `export class ${pascal}Theme {}`,
    "",
    "@locale({",
    `  id: "${id}.locale",`,
    `  namespace: "${id}",`,
    `  files: ["./assets/${id}.en.json"],`,
    "})",
    `export class ${pascal}Locale {}`,
    "",
    "@generator({",
    `  id: "${id}.generator",`,
    '  phase: "after-parse",',
    `  handler: "${pascal}Generator",`,
    "})",
    `export class ${pascal}Generator {`,
    "  transform(doclets: unknown[]): unknown[] {",
    "    return doclets;",
    "  }",
    "}",
    "",
    "export const plugin = definePlugin({",
    `  id: "${id}",`,
    "  contributions: [",
    `    ${pascal}PanelComponent,`,
    `    ${pascal}PageComponent,`,
    `    ${pascal}Theme,`,
    `    ${pascal}Locale,`,
    `    ${pascal}Generator,`,
    "  ],",
    "});",
    "",
  ].join("\n");
}

function stylesheet(id: string): string {
  const css = cssBase(id);
  return [
    `.${css}-panel {`,
    "  display: block;",
    "  padding: 0.5rem 0.75rem;",
    "  border: 1px solid currentColor;",
    "  border-radius: 0.5rem;",
    "}",
    "",
    `.${css}-panel-title {`,
    "  display: block;",
    "  font-weight: 600;",
    "}",
    "",
    `.${css}-page {`,
    "  display: block;",
    "  padding: 1rem;",
    "}",
    "",
  ].join("\n");
}

function locale(id: string, title: string): string {
  return `${JSON.stringify({ [localeKey(id)]: title }, null, 2)}\n`;
}

function readme(
  id: string,
  title: string,
  packageName: string,
  peers: Record<string, string>
): string {
  const peerLines = Object.entries(peers)
    .map(([name, range]) => `- \`${name}\`: \`${range}\``)
    .join("\n");
  return [
    `# ${title} docaf plugin`,
    "",
    `\`${packageName}\` is an installable docaf documentation plugin scaffolded with`,
    "`docaf plugin create`. It contributes a panel, a page, a theme, a locale namespace,",
    "and a build-time generator example through the Decaf plugin API (`decaf.plugin`",
    "`apiVersion` 2).",
    "",
    "## Contributions",
    "",
    `- Panel \`${id}.panel\` mounted in the \`docs.header\` slot`,
    `- Page \`plugins/${id}\``,
    `- Theme \`${id}\` (\`assets/${id}.css\`)`,
    `- Locale namespace \`${id}\` (\`assets/${id}.en.json\`)`,
    `- Generator \`${id}.generator\` (\`after-parse\` phase; see D6)`,
    "",
    "## Peer dependencies",
    "",
    "The plugin declares peer dependencies so it is only loaded with a compatible",
    "docaf host:",
    "",
    peerLines,
    "",
    "## Install, allowlist, build",
    "",
    "1. Install the package: `npm install <path-or-name>`.",
    `2. Allowlist it explicitly: add \`"${packageName}"\` to \`docaf.plugins\` in your`,
    `   project \`package.json\`, or pass \`--plugin ${packageName}\` to the build. docaf`,
    "   never scans `node_modules`; an installed but unlisted plugin is ignored.",
    "3. Build: `docaf build ...` (or `decaf docs build ...`).",
    `4. Open the generated site: the panel appears in the header and the page at`,
    `   \`#/plugins/${id}\`.`,
    "",
    "## Disable",
    "",
    `Remove \`"${packageName}"\` from the \`docaf.plugins\` allowlist (or drop the`,
    "`--plugin` flag) and rebuild. Nothing is auto-enabled.",
    "",
  ].join("\n");
}

function resolveTargetDirectory(
  root: string,
  id: string,
  directory: string | undefined
): string {
  if (!directory) return path.join(root, "plugins", id);
  return path.isAbsolute(directory)
    ? directory
    : path.resolve(root, directory);
}

function isNonEmptyDirectory(directory: string): boolean {
  try {
    return fs.readdirSync(directory).length > 0;
  } catch {
    return false;
  }
}

function addToProjectAllowlist(
  root: string,
  packageName: string
): boolean {
  const manifestPath = path.join(root, "package.json");
  if (!fs.existsSync(manifestPath)) {
    throw scaffoldFailure(
      "DOCAF_PLUGIN_SCAFFOLD_ALLOWLIST",
      `--allowlist was requested but no package.json exists at ${manifestPath}. Scaffold the plugin inside a project that has a package.json.`
    );
  }
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    throw scaffoldFailure(
      "DOCAF_PLUGIN_SCAFFOLD_ALLOWLIST",
      `Cannot update the project allowlist: package.json is not valid JSON (${
        error instanceof Error ? error.message : String(error)
      }).`
    );
  }
  const existing =
    manifest.docaf && typeof manifest.docaf === "object"
      ? (manifest.docaf as Record<string, unknown>)
      : {};
  const plugins = Array.isArray(existing.plugins)
    ? existing.plugins.filter((entry): entry is string => typeof entry === "string")
    : [];
  if (!plugins.includes(packageName)) plugins.push(packageName);
  manifest.docaf = { ...existing, plugins };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return true;
}

/**
 * @description Scaffolds an installable docaf plugin package on disk.
 * @summary Validates the plugin id and capabilities (throwing a `DocsBuildError` with a
 * `DOCAF_PLUGIN_SCAFFOLD_*` code on failure), resolves host versions to pin peer ranges, then
 * writes a `package.json` manifest (`decaf.plugin` apiVersion 2), an `index.ts` entry contributing
 * a panel, page, theme, locale namespace, and generator example, the matching CSS and locale
 * assets, and a README. It refuses to write into a non-empty directory unless `force` is set, and
 * optionally appends the generated package name to the project allowlist. This only writes files;
 * it never installs or builds the plugin.
 * @function scaffoldPlugin
 * @param {ScaffoldPluginOptions} options - The plugin definition and target location.
 * @returns {ScaffoldPluginResult} The written directory, package name, plugin id, relative file list, and allowlist status.
 * @throws {DocsBuildError} When the id or a capability is invalid, the target directory is non-empty without `force`, or the allowlist cannot be updated.
 * @memberOf module:docaf
 */
export function scaffoldPlugin(
  options: ScaffoldPluginOptions
): ScaffoldPluginResult {
  const id = assertPluginId(options.id);
  const root = path.resolve(options.root);
  const title = options.title?.trim().length ? options.title.trim() : titleCase(id);
  const packageName =
    options.name?.trim().length ? options.name.trim() : `docaf-plugin-${id}`;
  const capabilities = normalizeCapabilities(options.capabilities, id);
  const versions = resolveHostPluginVersions(
    options.docafPackageRoot ?? root
  );
  const peers = scaffoldPeerDependencies(versions);
  const directory = resolveTargetDirectory(root, id, options.directory);

  if (!options.force && isNonEmptyDirectory(directory)) {
    throw scaffoldFailure(
      "DOCAF_PLUGIN_SCAFFOLD_EXISTS",
      `Target directory ${directory} is not empty. Pick another --dir or pass --force to overwrite it.`
    );
  }

  const files: Record<string, string> = {
    "package.json": packageManifest(packageName, id, capabilities, peers),
    "index.ts": entryModule(id, title, packageName),
    [`assets/${id}.css`]: stylesheet(id),
    [`assets/${id}.en.json`]: locale(id, title),
    "README.md": readme(id, title, packageName, peers),
  };

  fs.mkdirSync(directory, { recursive: true });
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(directory, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, "utf8");
  }

  const allowlisted = options.allowlist
    ? addToProjectAllowlist(root, packageName)
    : false;

  return {
    directory,
    packageName,
    pluginId: id,
    files: Object.keys(files),
    allowlisted,
  };
}
