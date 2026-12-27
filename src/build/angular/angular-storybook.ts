import fs from "node:fs/promises";
import path from "node:path";
import type { DocsBuildContext } from "../DocsBuildTarget";
import type { AngularBuildHost } from "./angular-build-host";

/**
 * @description Copies a project's prebuilt Storybook into the generated site
 * and points storybook previews at the copied `iframe.html`.
 * @summary No-op when the project has no `storybook-static` directory. The
 * iframe URL honors the configured base href so the storybook works over
 * `file://` and under a sub-path. Resolves the prefix and local copy location
 * through {@link resolveStorybookPrefix}, fills in each storybook preview's
 * `iframeUrl` from its `entry`, copies the catalog into the resolved output
 * directory, and records its top-level output entry on the host so cleanup
 * preserves it.
 * @param {AngularBuildHost} host - Shared host holding the snapshot and storybook state.
 * @param {DocsBuildContext} context - the active build context.
 * @param {string} outputDirectory - the site output directory.
 * @returns {Promise<void>} resolves when the storybook is wired.
 * @function wireStorybook
 * @category Build
 * @memberOf module:docaf.build
 */
export async function wireStorybook(
  host: AngularBuildHost,
  context: DocsBuildContext,
  outputDirectory: string
): Promise<void> {
  const snapshot = host.snapshot;
  if (!snapshot) return;
  host.storybookCatalogTopLevel = undefined;
  const staticDir = path.join(context.projectRoot, "storybook-static");
  let available = false;
  try {
    available = (await fs.stat(staticDir)).isDirectory();
  } catch {
    available = false;
  }
  if (!available) return;
  const baseHref = context.config.output?.baseHref ?? "./";
  const configured = storybookBasePath(context.config);
  const defaultPrefix = /^(\.\/|\/|[a-z]+:)/i.test(baseHref)
    ? `${baseHref.replace(/\/?$/, "/")}storybook`
    : "storybook";
  const { prefix, copyRelative } = resolveStorybookPrefix(
    configured,
    defaultPrefix
  );
  const copyDirectory = copyRelative
    ? path.join(outputDirectory, copyRelative)
    : undefined;
  for (const preview of snapshot.tables.componentPreviews) {
    if (preview.kind !== "storybook" || preview.iframeUrl) continue;
    const id = preview.entry;
    if (!id) continue;
    preview.iframeUrl = `${prefix.replace(
      /\/?$/,
      "/"
    )}iframe.html?id=${encodeURIComponent(id)}&viewMode=story`;
  }
  if (copyDirectory && copyRelative) {
    await fs.cp(staticDir, copyDirectory, {
      recursive: true,
      force: true,
    });
    host.storybookCatalogTopLevel = copyRelative.split("/")[0];
  }
}

/**
 * @description Resolves the Storybook URL prefix and the relative catalog copy location.
 * @summary Decides the iframe URL prefix for storybook previews together with the relative
 * directory the prebuilt catalog is copied to, keeping both consistent. An unset configured
 * prefix keeps the historical `<baseHref>/storybook` behaviour derived from `defaultPrefix`,
 * an `http(s)://` URL is returned verbatim as a remote prefix with no local copy, and any
 * other value is sanitised into a safe relative path (an absolute path keeps its leading `/`
 * in the URL prefix while the copied directory stays relative).
 * @param {string | undefined} configured - The configured Storybook base path, or `undefined`
 * to keep the default prefix.
 * @param {string} defaultPrefix - The historical prefix derived from the output `baseHref`.
 * @returns {{ prefix: string; copyRelative?: string }} The iframe URL prefix and, for local
 * catalogs, the relative directory to copy the prebuilt Storybook into; `copyRelative` is
 * `undefined` for remote prefixes.
 * @function resolveStorybookPrefix
 * @category Build
 * @memberOf module:docaf.build
 */
export function resolveStorybookPrefix(
  configured: string | undefined,
  defaultPrefix: string
): { prefix: string; copyRelative?: string } {
  if (!configured) {
    return {
      prefix: defaultPrefix,
      copyRelative: localStorybookRelative(defaultPrefix),
    };
  }
  if (/^https?:\/\//i.test(configured)) {
    return { prefix: configured };
  }
  const sanitized = sanitizeStorybookRelative(configured);
  if (!sanitized) {
    return {
      prefix: defaultPrefix,
      copyRelative: localStorybookRelative(defaultPrefix),
    };
  }
  return {
    prefix: /^\//.test(configured) ? `/${sanitized}` : sanitized,
    copyRelative: sanitized,
  };
}

/**
 * @description Maps a Storybook prefix to a safe relative catalog copy path.
 * @summary Returns `undefined` for remote `http(s)://` prefixes, which are not copied
 * locally, and otherwise normalises the prefix with
 * {@link sanitizeStorybookRelative}, returning `undefined` when the
 * sanitised result is empty.
 * @param {string} prefix - The Storybook URL prefix to inspect.
 * @returns {string | undefined} The relative copy directory, or `undefined` when the prefix is
 * remote or sanitises to an empty path.
 * @function localStorybookRelative
 * @category Build
 * @memberOf module:docaf.build
 */
export function localStorybookRelative(prefix: string): string | undefined {
  if (/^https?:\/\//i.test(prefix)) return undefined;
  return sanitizeStorybookRelative(prefix) || undefined;
}

/**
 * @description Normalises a Storybook prefix into a safe relative path.
 * @summary Strips a leading `./` or `/`, drops empty and `.` segments, and clamps `..`
 * traversal by popping the accumulated segments, so a configured prefix can never escape the
 * output directory.
 * @param {string} prefix - The raw Storybook prefix to normalise.
 * @returns {string} The sanitised relative path, or an empty string when no segment survives.
 * @function sanitizeStorybookRelative
 * @category Build
 * @memberOf module:docaf.build
 */
export function sanitizeStorybookRelative(prefix: string): string {
  const segments: string[] = [];
  const stripped = prefix.replace(/^\.?\//, "");
  for (const segment of stripped.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return segments.join("/");
}

/**
 * @description Resolves the configurable Storybook URL prefix.
 * @summary Accepts `output.storybookBasePath` or `storybook.basePath`; the
 * value is used verbatim as the story URL prefix (relative path, absolute
 * path, or https URL). When unset the target keeps the historical
 * `<baseHref>/storybook` behaviour.
 * @param {DocsBuildContext["config"]} config - the active docs configuration.
 * @returns {string | undefined} the configured prefix, or undefined.
 * @function storybookBasePath
 * @category Build
 * @memberOf module:docaf.build
 */
export function storybookBasePath(
  config: DocsBuildContext["config"]
): string | undefined {
  const output = config.output as { storybookBasePath?: unknown } | undefined;
  const storybook = (config as { storybook?: { basePath?: unknown } })
    .storybook;
  const value = output?.storybookBasePath ?? storybook?.basePath;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
}

/**
 * @description Normalizes the configured Storybook origins list for the runtime config.
 * @summary Reads `storybook.origins`, discarding non-string and blank entries, parsing each
 * remaining value with `new URL`, and returning the deduplicated-looking list of normalized
 * origins (`scheme://host[:port]`). Malformed values are ignored so the runtime falls back
 * safely.
 * @param {DocsBuildContext["config"]} config - the active docs configuration.
 * @returns {string[]} The normalized origins in configuration order, possibly empty.
 * @function storybookOrigins
 * @category Build
 * @memberOf module:docaf.build
 */
export function storybookOrigins(config: DocsBuildContext["config"]): string[] {
  const storybook = (config as { storybook?: { origins?: unknown } }).storybook;
  const origins = storybook?.origins;
  if (!Array.isArray(origins)) return [];
  const normalized: string[] = [];
  for (const origin of origins) {
    if (typeof origin !== "string" || !origin.trim().length) continue;
    try {
      normalized.push(new URL(origin.trim()).origin);
    } catch {
      // Ignore malformed origins; the runtime falls back safely.
    }
  }
  return normalized;
}
