import { Model } from "@decaf-ts/decorator-validation";
import type { DocsSiteLayout } from "../ui/layouts/DocsSiteLayout";

/**
 * @description Current schema version of the compact per-page layout payload.
 * @summary Bumped whenever the serialized layout shape changes incompatibly, so
 * a runtime can reject or migrate payloads produced by an older build.
 * @const DOCS_LAYOUT_PAYLOAD_VERSION
 * @type {number}
 * @memberOf module:docaf
 */
export const DOCS_LAYOUT_PAYLOAD_VERSION = 1;

/**
 * @description Global registry key holding the per-route layout payloads.
 * @summary Each generated `assets/docs/layouts/<key>.js` script registers its
 * payload under its canonical route on `globalThis[DOCS_LAYOUT_REGISTRY_GLOBAL]`,
 * letting the runtime resolve a route's layout without a JSON fetch.
 * @const DOCS_LAYOUT_REGISTRY_GLOBAL
 * @type {string}
 * @memberOf module:docaf
 */
export const DOCS_LAYOUT_REGISTRY_GLOBAL = "__DOCAF_PAGE_LAYOUTS__";

/**
 * @description Global registry key holding the shared navigation payloads.
 * @summary The generated `assets/docs/navigation.js` script assigns a map of
 * navigation uid to navigation payload on this global, so every page can reuse
 * one shared sidebar tree instead of embedding it in each layout.
 * @const DOCS_NAVIGATION_REGISTRY_GLOBAL
 * @type {string}
 * @memberOf module:docaf
 */
export const DOCS_NAVIGATION_REGISTRY_GLOBAL = "__DOCAF_PAGE_NAVIGATION__";

/**
 * @description Directory (relative to the site root) containing the per-route
 * layout payload scripts.
 * @const DOCS_LAYOUT_DIRECTORY
 * @type {string}
 * @memberOf module:docaf
 */
export const DOCS_LAYOUT_DIRECTORY = "assets/docs/layouts";

/**
 * @description Compact serialized layout for a single documentation route.
 * @summary Produced at build time by {@link serializeDocsLayout} and consumed by
 * {@link deserializeDocsLayout}; carries only the resolved page layout plus the
 * metadata the runtime needs to associate it with a route and navigation.
 * @interface DocsLayoutPayload
 * @memberOf module:docaf
 */
export interface DocsLayoutPayload {
  /** Payload schema version (see {@link DOCS_LAYOUT_PAYLOAD_VERSION}). */
  version: number;
  /** Canonical documentation route the layout belongs to. */
  route: string;
  /** Uid of the shared navigation payload this layout references, when any. */
  navigationUid?: string;
  /** Build identifier of the snapshot that produced this layout, when known. */
  buildId?: string;
  /** Serialized layout tree (see {@link serializeDocsLayout}). */
  layout: unknown;
}

/**
 * @description Serialized shared navigation tree for the docs sidebar.
 * @summary Extracted once per navigation uid at build time by
 * {@link serializeDocsNavigation} and shared across pages through the
 * {@link DOCS_NAVIGATION_REGISTRY_GLOBAL} registry.
 * @interface DocsNavigationPayload
 * @memberOf module:docaf
 */
export interface DocsNavigationPayload {
  /** Sidebar title, when the navigation defines one. */
  title?: string;
  /** Serialized navigation entries (labels, routes, anchors, children). */
  items: unknown[];
}

/**
 * @description Options controlling {@link serializeDocsLayout}.
 * @summary Lets the build choose the payload route, rebase relative asset URLs
 * for a page's depth, and strip the shared search/navigation payloads that are
 * shipped separately.
 * @interface DocsLayoutSerializeOptions
 * @memberOf module:docaf
 */
export interface DocsLayoutSerializeOptions {
  /** Route to record in the payload; defaults to the layout's own route. */
  route?: string;
  /** Relative prefix used to rebase relative iframe URLs for the page depth. */
  prefix?: string;
  /** When not `false`, clears the sidebar search entries (shipped separately). */
  stripSearch?: boolean;
  /** When `true`, clears the sidebar navigation items (shipped separately). */
  stripNavigation?: boolean;
  /** Shared navigation uid to record on the payload. */
  navigationUid?: string;
  /** Build identifier to record on the payload. */
  buildId?: string;
}

/**
 * @description Normalizes any route-like string into the canonical docs route.
 * @summary Strips the hash and query, decodes the path, ensures a single leading
 * slash, and removes trailing slashes so build-time keys and runtime lookups
 * always agree. Undecodable values are kept verbatim and the empty route becomes
 * `"/"`.
 * @param {string} path - route, URL path, or hash fragment to normalize.
 * @returns {string} the canonical route (always starting with `/`).
 * @function canonicalDocsRoute
 * @memberOf module:docaf
 */
export function canonicalDocsRoute(path: string): string {
  let value = String(path ?? "").trim();
  const hash = value.indexOf("#");
  if (hash >= 0) value = value.slice(0, hash);
  const query = value.indexOf("?");
  if (query >= 0) value = value.slice(0, query);
  try {
    value = decodeURI(value);
  } catch {
    // Keep undecodable routes verbatim.
  }
  if (!value.startsWith("/")) value = `/${value}`;
  if (value.length > 1) value = value.replace(/\/+$/, "");
  return value || "/";
}

function layoutRouteHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/**
 * @description Computes the stable, filesystem-safe key for a route's layout
 * payload.
 * @summary Slugifies the canonical route (lowercase, non-alphanumerics collapsed
 * to dashes) and appends a short FNV-1a hash so distinct routes never collide.
 * The home route maps to `"home"`.
 * @param {string} route - documentation route to key.
 * @returns {string} the layout route key.
 * @function docsLayoutRouteKey
 * @memberOf module:docaf
 */
export function docsLayoutRouteKey(route: string): string {
  const canonical = canonicalDocsRoute(route);
  if (canonical === "/") return "home";
  const slug = canonical
    .replace(/^\/+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${slug || "page"}-${layoutRouteHash(canonical)}`;
}

/**
 * @description Computes the site-relative file path of a route's layout payload
 * script.
 * @param {string} route - documentation route.
 * @returns {string} path such as `assets/docs/layouts/classes-foo-1a2b3c.js`.
 * @function docsLayoutPayloadFile
 * @memberOf module:docaf
 */
export function docsLayoutPayloadFile(route: string): string {
  return `${DOCS_LAYOUT_DIRECTORY}/${docsLayoutRouteKey(route)}.js`;
}

/**
 * @description Builds the runtime URL of a route's layout payload script.
 * @summary Joins the runtime assets base (with a guaranteed trailing slash) with
 * {@link docsLayoutPayloadFile}; the payload scripts are loaded via a script tag
 * so they work over `file://` without fetch.
 * @param {string} route - documentation route.
 * @param {string} [assetsBase="./"] - runtime assets base directory.
 * @returns {string} the script URL.
 * @function docsLayoutScriptUrl
 * @memberOf module:docaf
 */
export function docsLayoutScriptUrl(route: string, assetsBase = "./"): string {
  const base = assetsBase.endsWith("/") ? assetsBase : `${assetsBase}/`;
  return `${base}${docsLayoutPayloadFile(route)}`;
}

function serializeNode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((entry) => serializeNode(entry));
  if (value instanceof Model) {
    const out: Record<string, unknown> = {
      __model: value.constructor.name,
    };
    for (const key of Object.keys(value)) {
      const entry = (value as unknown as Record<string, unknown>)[key];
      if (entry === undefined) continue;
      out[key] = serializeNode(entry);
    }
    return out;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>)) {
      const entry = (value as Record<string, unknown>)[key];
      if (entry === undefined) continue;
      out[key] = serializeNode(entry);
    }
    return out;
  }
  return value;
}

function rebaseRelativeUrls(node: unknown, prefix: string): void {
  if (Array.isArray(node)) {
    for (const entry of node) rebaseRelativeUrls(entry, prefix);
    return;
  }
  if (!node || typeof node !== "object") return;
  const record = node as Record<string, unknown>;
  const iframeUrl = record["iframeUrl"];
  if (
    typeof iframeUrl === "string" &&
    iframeUrl.length &&
    !/^(?:[a-z]+:|\/)/i.test(iframeUrl)
  ) {
    record["iframeUrl"] = `${prefix}${iframeUrl.replace(/^\.?\//, "")}`;
  }
  for (const entry of Object.values(record)) rebaseRelativeUrls(entry, prefix);
}

function deserializeNode(node: unknown): unknown {
  if (Array.isArray(node)) return node.map((entry) => deserializeNode(entry));
  if (!node || typeof node !== "object") return node;
  const record = node as Record<string, unknown>;
  const props: Record<string, unknown> = {};
  for (const key of Object.keys(record)) {
    if (key === "__model") continue;
    props[key] = deserializeNode(record[key]);
  }
  const modelName = record["__model"];
  if (typeof modelName === "string") {
    const clazz = Model.get(modelName);
    if (clazz) return new clazz(props);
  }
  return props;
}

/**
 * @description Serializes the shared sidebar navigation of a layout.
 * @summary Extracts the sidebar title and items from a resolved {@link DocsSiteLayout}
 * and serializes them into a transport-safe payload that can be shared by every
 * page through the navigation registry.
 * @param {DocsSiteLayout} layout - resolved layout whose sidebar should be shared.
 * @returns {DocsNavigationPayload} the serialized navigation payload.
 * @function serializeDocsNavigation
 * @memberOf module:docaf
 */
export function serializeDocsNavigation(
  layout: DocsSiteLayout
): DocsNavigationPayload {
  const sidebar = (layout as any)?.body?.sidebar;
  return {
    title: sidebar?.title,
    items: serializeNode(sidebar?.items ?? []) as unknown[],
  };
}

/**
 * @description Serializes a resolved page layout into a compact payload.
 * @summary Converts Decaf model instances into plain `{ __model, ...props }`
 * objects, optionally strips the shared search and navigation payloads, rebases
 * relative iframe URLs for the page depth, and records the canonical route plus
 * any navigation/build identifiers.
 * @param {DocsSiteLayout} layout - resolved layout to serialize.
 * @param {DocsLayoutSerializeOptions} [options={}] - serialization options.
 * @returns {DocsLayoutPayload} the serialized layout payload.
 * @function serializeDocsLayout
 * @memberOf module:docaf
 */
export function serializeDocsLayout(
  layout: DocsSiteLayout,
  options: DocsLayoutSerializeOptions = {}
): DocsLayoutPayload {
  const route = canonicalDocsRoute(options.route ?? layout.route ?? "/");
  const node = serializeNode(layout);
  if (options.stripSearch !== false) {
    const search = (node as any)?.body?.sidebar?.search;
    if (search && Array.isArray(search.entries)) search.entries = [];
  }
  if (options.stripNavigation) {
    const sidebar = (node as any)?.body?.sidebar;
    if (sidebar && Array.isArray(sidebar.items)) sidebar.items = [];
  }
  if (options.prefix) rebaseRelativeUrls(node, options.prefix);
  return {
    version: DOCS_LAYOUT_PAYLOAD_VERSION,
    route,
    ...(options.navigationUid ? { navigationUid: options.navigationUid } : {}),
    ...(options.buildId ? { buildId: options.buildId } : {}),
    layout: node,
  } as DocsLayoutPayload;
}

/**
 * @description Computes the site-relative path of the shared navigation payload
 * script.
 * @returns {string} the path `assets/docs/navigation.js`.
 * @function docsNavigationPayloadFile
 * @memberOf module:docaf
 */
export function docsNavigationPayloadFile(): string {
  return `${DOCS_LAYOUT_DIRECTORY.replace(/\/layouts$/, "")}/navigation.js`;
}

/**
 * @description Renders the shared navigation payload script.
 * @summary Produces a classic data script that assigns the navigation map to
 * `globalThis.__DOCAF_PAGE_NAVIGATION__`, matching
 * {@link DOCS_NAVIGATION_REGISTRY_GLOBAL}.
 * @param {Record<string, DocsNavigationPayload>} navigations - navigation payloads keyed by uid.
 * @returns {string} the JavaScript source to write to `assets/docs/navigation.js`.
 * @function navigationPayloadScript
 * @memberOf module:docaf
 */
export function navigationPayloadScript(
  navigations: Record<string, DocsNavigationPayload>
): string {
  return `globalThis.__DOCAF_PAGE_NAVIGATION__ = ${JSON.stringify(
    navigations
  )};\n`;
}

/**
 * @description Rehydrates a layout from a serialized payload.
 * @summary Accepts either a full {@link DocsLayoutPayload} or a raw serialized
 * layout tree, and reconstructs Decaf model instances registered through
 * `Model.get` where `__model` markers are present. Unknown markers fall back to
 * plain objects so a newer build cannot break an older runtime.
 * @param {unknown} payload - serialized payload or layout tree.
 * @returns {DocsSiteLayout} the deserialized site layout.
 * @function deserializeDocsLayout
 * @memberOf module:docaf
 */
export function deserializeDocsLayout(payload: unknown): DocsSiteLayout {
  const source =
    payload && typeof payload === "object" && "layout" in payload
      ? (payload as { layout: unknown }).layout
      : payload;
  return deserializeNode(source) as DocsSiteLayout;
}

/**
 * @description Renders a per-route layout payload script.
 * @summary Produces a classic data script that registers the payload under its
 * canonical route on `globalThis.__DOCAF_PAGE_LAYOUTS__`, matching
 * {@link DOCS_LAYOUT_REGISTRY_GLOBAL}, so the runtime can load a page layout with
 * a script tag instead of a network fetch.
 * @param {DocsLayoutPayload} payload - layout payload to register.
 * @returns {string} the JavaScript source written to the route's layout file.
 * @function layoutPayloadScript
 * @memberOf module:docaf
 */
export function layoutPayloadScript(payload: DocsLayoutPayload): string {
  const route = canonicalDocsRoute(payload.route);
  return `(function(){var r=globalThis.${DOCS_LAYOUT_REGISTRY_GLOBAL}=globalThis.${DOCS_LAYOUT_REGISTRY_GLOBAL}||{};r[${JSON.stringify(
    route
  )}]=${JSON.stringify(payload)};})();\n`;
}
