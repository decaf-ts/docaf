import fs from "node:fs";
import path from "node:path";
import {
  DocComponentModel,
  DocComponentPreviewModel,
  DocsIds,
  type DocletModel,
  type DocTagModel,
} from "../../models";
import type { GeneratedDocsStore } from "../store";
import type { DecafDocsPlugin, DocsSourceContext } from "../types";
import type { TagResolver } from "./CategoryPlugin";

function tagValue(tag: DocTagModel | undefined): string {
  return (tag?.value ?? "").replace(/^\s*\{[^}]*\}\s*/, "").trim();
}

function findTag(
  tags: readonly DocTagModel[],
  name: string,
  legacyName?: string
): DocTagModel | undefined {
  const tag = tags.find((candidate) => candidate.name === name);
  if (tag || !legacyName) return tag;
  return tags.find((candidate) => candidate.name === legacyName);
}

function kebab(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function storyBaseName(file: string): string {
  return path
    .basename(file)
    .replace(/\.stories?\.[cm]?[jt]sx?$/i, "")
    .replace(/\.[cm]?[jt]sx?$/i, "");
}

/**
 * @description Resolves the Storybook story id for a `@story` export.
 * @summary Prefers the `id` query parameter of an explicit `@story-iframe` URL, then an entry in
 * the configured `"file#Export"` id map, and finally a kebab-cased `<component>--<export>` id
 * derived from the story file (falling back to the documented source file when no story file is
 * given).
 * @function storyIdOf
 * @param {string} [storybookFile] Story file path named by the `@story` tag, when present.
 * @param {string} sourceFile Source file of the owning component, used when no story file exists.
 * @param {string} exportName Story export name; an empty value derives the `default` id segment.
 * @param {string} [iframeUrl] Explicit `@story-iframe` URL whose `id` query parameter wins when present.
 * @param {Readonly<Record<string, string>>} [idMap] `"file#Export"` to story-id overrides from the config.
 * @returns {string} The story id used for the preview entry and composed `iframe.html` URL.
 * @memberOf module:docaf
 */
function storyIdOf(
  storybookFile: string | undefined,
  sourceFile: string,
  exportName: string,
  iframeUrl: string | undefined,
  idMap?: Readonly<Record<string, string>>
): string {
  if (iframeUrl) {
    try {
      const id = new URL(iframeUrl).searchParams.get("id");
      if (id) return id;
    } catch {
      // fall through to the derived id
    }
  }
  if (storybookFile && idMap) {
    const mapped = idMap[`${storybookFile}#${exportName}`];
    if (mapped && mapped.trim().length) return mapped.trim();
  }
  const file = storybookFile ?? sourceFile;
  const component = kebab(storyBaseName(file)) || "story";
  const story = kebab(exportName) || "default";
  return `${component}--${story}`;
}

function inside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative.length === 0 ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

function normalizeOrigin(origin: string): string | undefined {
  try {
    return new URL(origin).origin;
  } catch {
    return undefined;
  }
}

function isHttps(value: string): boolean {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * @description Configuration for {@link StorybookPlugin}.
 * @summary Supplies the generated docs store that the plugin reads components
 * from and writes previews into, the tag resolver used to read `@story`
 * tags from each doclet, and the allow-lists that constrain story file paths
 * and iframe origins.
 * @interface StorybookPluginOptions
 * @property {GeneratedDocsStore} store Store used to look up the extracted component and persist storybook previews.
 * @property {TagResolver} resolveTags Resolves the doclet tags scanned for `@story`, `@story-iframe`, and `@story-export` (the legacy `@storybook*` spellings are accepted as aliases).
 * @property {readonly string[]} [allowedRoots] Directories a `@story` file path must resolve within; file-based stories are rejected when this is empty.
 * @property {string} [storybookUrl] Base URL of a hosted Storybook, used to build `iframe.html` URLs and to allow its origin.
 * @property {readonly string[]} [allowedOrigins] Additional https origins allowed for `@story-iframe`; the origin of `storybookUrl` is always allowed.
 * @property {Readonly<Record<string, string>>} [storyIdMap] `"file#Export"` to real Storybook story-id overrides; used to replace the derived `<component>--<export>` id when present.
 * @memberOf module:docaf
 */
export interface StorybookPluginOptions {
  store: GeneratedDocsStore;
  resolveTags: TagResolver;
  allowedRoots?: readonly string[];
  storybookUrl?: string;
  allowedOrigins?: readonly string[];
  storyIdMap?: Readonly<Record<string, string>>;
}

/**
 * @description BetterDocs plugin that turns Storybook tags on a component doclet into a storybook preview entry.
 * @summary Handles the `@story` (relative story file) and
 * `@story-iframe` (explicit https URL) tags on doclets that also carry an
 * `@component` class, resolving the story id from the iframe `id` query parameter,
 * a configured `"file#Export"` id map, or the file/export name in that order. The legacy
 * `@storybook`,
 * `@storybook-export`, and `@storybook-iframe` spellings remain accepted as
 * aliases. Story file paths must be relative, must
 * resolve inside one of {@link StorybookPluginOptions.allowedRoots}, and must
 * exist; iframe URLs must use https and belong to an allowed origin. A valid
 * story becomes a {@link DocComponentPreviewModel} of kind `"storybook"`, is
 * added to the store, and is linked onto the owning component. Invalid stories
 * raise the corresponding `DOCAF_STORYBOOK_*` diagnostic and are skipped.
 * @param {StorybookPluginOptions} options Store, tag resolver, and security allow-lists for the plugin.
 * @class StorybookPlugin
 * @implements {DecafDocsPlugin}
 * @example
 * ```ts
 * const plugin = new StorybookPlugin({
 *   store,
 *   resolveTags, // resolves the tags of a doclet
 *   allowedRoots: ["./src"],
 *   storybookUrl: "https://storybook.example.com",
 * });
 * plugin.newDoclet(doclet, source);
 * ```
 */
export class StorybookPlugin implements DecafDocsPlugin {
  /**
   * @description Fixed plugin identifier used for registration and diagnostics.
   * @summary Always `"storybook"`.
   */
  readonly name = "storybook";
  private readonly store: GeneratedDocsStore;
  private readonly resolveTags: TagResolver;
  private readonly roots: string[];
  private readonly storybookUrl?: string;
  private readonly origins: Set<string>;
  private readonly storyIdMap?: Readonly<Record<string, string>>;

  constructor(options: StorybookPluginOptions) {
    this.store = options.store;
    this.resolveTags = options.resolveTags;
    this.roots = (options.allowedRoots ?? []).map((root) => {
      const resolved = path.resolve(root);
      try {
        return fs.realpathSync(resolved);
      } catch {
        return resolved;
      }
    });
    this.storybookUrl = options.storybookUrl;
    this.storyIdMap = options.storyIdMap;
    this.origins = new Set(
      (options.allowedOrigins ?? [])
        .map(normalizeOrigin)
        .filter((origin): origin is string => Boolean(origin))
    );
    const baseOrigin = this.storybookUrl
      ? normalizeOrigin(this.storybookUrl)
      : undefined;
    if (baseOrigin) this.origins.add(baseOrigin);
  }

  /**
   * @description Creates a Storybook preview for a doclet that carries an `@story` tag.
   * @summary Resolves the doclet tags, requires a matching extracted component,
   * validates the requested story file or iframe URL, derives the story id, and
   * registers a `"storybook"` preview in the store. Emits `DOCAF_STORYBOOK_*`
   * diagnostics and changes nothing when the tag is absent or invalid.
   * @param {DocletModel} doclet The doclet being processed by the pipeline.
   * @param {DocsSourceContext} source The source context, providing the filename, roots, and diagnostics sink.
   * @returns {void}
   */
  newDoclet(doclet: DocletModel, source: DocsSourceContext): void {
    const tags = this.resolveTags(doclet);
    const fileTag = findTag(tags, "story", "storybook");
    const iframeTag = findTag(tags, "story-iframe", "storybook-iframe");
    if (!fileTag && !iframeTag) return;

    const component = this.componentFor(doclet);
    if (!component) {
      source.diagnostics.warning(
        "DOCAF_STORYBOOK_COMPONENT_MISSING",
        `@story requires an @component class; ${doclet.longname} has no extracted component`
      );
      return;
    }

    const exportName =
      tagValue(findTag(tags, "story-export", "storybook-export")) || "Default";
    let storybookFile: string | undefined;
    let iframeUrl: string | undefined;

    if (fileTag) {
      const requested = tagValue(fileTag);
      if (!requested) {
        source.diagnostics.error(
          "DOCAF_STORYBOOK_PATH",
          `@story on ${doclet.longname} is missing a story file path`
        );
        return;
      }
      if (path.isAbsolute(requested)) {
        source.diagnostics.error(
          "DOCAF_STORYBOOK_PATH",
          `@story path "${requested}" must be relative to the documented source`
        );
        return;
      }
      const candidate = path.resolve(path.dirname(source.filename), requested);
      const resolved = this.resolveWithinRoots(candidate);
      if (!resolved) {
        source.diagnostics.error(
          "DOCAF_STORYBOOK_TRAVERSAL",
          `@story path "${requested}" escapes the documented source root`
        );
        return;
      }
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        source.diagnostics.error(
          "DOCAF_STORYBOOK_MISSING",
          `@story file "${requested}" does not exist`
        );
        return;
      }
      storybookFile = this.relativeToRoot(resolved);
    }

    if (iframeTag) {
      const explicitUrl = tagValue(iframeTag);
      if (!explicitUrl || !isHttps(explicitUrl)) {
        source.diagnostics.error(
          "DOCAF_STORYBOOK_URL",
          `@story-iframe on ${doclet.longname} must be an https URL`
        );
        return;
      }
      const origin = normalizeOrigin(explicitUrl);
      if (!origin || !this.origins.has(origin)) {
        source.diagnostics.error(
          "DOCAF_STORYBOOK_ORIGIN",
          `@story-iframe origin "${origin ?? explicitUrl}" is not allowed; configure --storybook-allow or --storybook-url`
        );
        return;
      }
      iframeUrl = explicitUrl;
    }

    const storyId = storyIdOf(
      storybookFile,
      component.sourceFile,
      exportName,
      iframeUrl,
      this.storyIdMap
    );

    if (!iframeUrl && this.storybookUrl) {
      iframeUrl = `${this.storybookUrl.replace(/\/$/, "")}/iframe.html?id=${encodeURIComponent(
        storyId
      )}`;
    }

    const preview = new DocComponentPreviewModel({
      uid: DocsIds.componentPreview(component.uid, `storybook:${storyId}`),
      componentUid: component.uid,
      name: storyId,
      kind: "storybook",
      framework: component.framework,
      entry: storyId,
      sourceFile: component.sourceFile,
      storybookFile,
      storybookExport: exportName,
      iframeUrl,
      controls: [],
      inputDefaults: {},
    });
    this.store.add("componentPreviews", preview);
    component.previewUids = [
      ...new Set([...(component.previewUids ?? []), preview.uid]),
    ];
    this.store.add("components", component);
  }

  private componentFor(doclet: DocletModel): DocComponentModel | undefined {
    if (doclet.componentId)
      return this.store
        .get<DocComponentModel>("components")
        .find((component) => component.uid === doclet.componentId);
    return this.store
      .get<DocComponentModel>("components")
      .find((component) => component.docletUid === doclet.uid);
  }

  private resolveWithinRoots(candidate: string): string | undefined {
    let real = candidate;
    try {
      real = fs.realpathSync(candidate);
    } catch {
      real = candidate;
    }
    for (const root of this.roots) {
      if (inside(root, real)) return real;
    }
    return undefined;
  }

  private relativeToRoot(resolved: string): string {
    for (const root of this.roots) {
      if (inside(root, resolved)) {
        return path.relative(root, resolved).split(path.sep).join("/");
      }
    }
    return resolved.split(path.sep).join("/");
  }
}
