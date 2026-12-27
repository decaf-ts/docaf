/**
 * @description Doclet kinds rendered with the class-style page layout.
 * @summary Pages whose kind is in this set use the class layout (breadcrumbs, header, sections,
 * and related symbols); all other non-special kinds fall back to the generic page layout.
 * @const CLASS_KINDS
 * @category UI
 * @memberOf module:docaf
 */
export const CLASS_KINDS = new Set([
  "class",
  "interface",
  "module",
  "namespace",
  "typedef",
  "enum",
  "mixin",
  "external",
  "function",
]);

/**
 * @description Normalizes an arbitrary path into a canonical documentation route.
 * @summary When the path carries a `#` whose fragment starts with `/`, that fragment becomes the
 * route (route records store their anchor as a rooted fragment); otherwise anything from a
 * trailing `#` onward is dropped, as is any query string. A leading `/` is added when missing
 * and trailing slashes are removed, with empty or falsy input normalizing to `/`.
 * @param {string} path - Raw route or URL path to normalize.
 * @returns {string} The canonical `/`-rooted route.
 * @function normalizeRoute
 * @category UI
 * @memberOf module:docaf
 */
export function normalizeRoute(path: string): string {
  if (!path) return "/";
  let route = path;
  const hash = route.indexOf("#");
  if (hash >= 0) {
    const hashRoute = route.slice(hash + 1);
    route = hashRoute.startsWith("/") ? hashRoute : route.slice(0, hash);
  }
  const fragment = route.indexOf("#");
  if (fragment >= 0) route = route.slice(0, fragment);
  const query = route.indexOf("?");
  if (query >= 0) route = route.slice(0, query);
  if (!route.startsWith("/")) route = `/${route}`;
  if (route.length > 1) route = route.replace(/\/+$/, "");
  return route || "/";
}

/**
 * @description Comparator that orders records by numeric order then by uid.
 * @summary Sorts ascending by `order` (missing orders treated as 0) and breaks ties with a
 * locale-aware comparison of `uid`, giving deterministic ordering.
 * @param {{ order?: number; uid: string }} a - First record to compare.
 * @param {{ order?: number; uid: string }} b - Second record to compare.
 * @returns {number} Negative when `a` sorts before `b`, positive after, and 0 when equal.
 * @function byOrderThenUid
 * @category UI
 * @memberOf module:docaf
 */
export function byOrderThenUid(
  a: { order?: number; uid: string },
  b: { order?: number; uid: string }
): number {
  return (a.order ?? 0) - (b.order ?? 0) || a.uid.localeCompare(b.uid);
}

/**
 * @description Trims a string and collapses empty results to `undefined`.
 * @summary Returns `undefined` for `undefined`, `null`, or whitespace-only values; otherwise
 * returns the trimmed value.
 * @param {string | undefined} value - The value to normalize.
 * @returns {string | undefined} The trimmed non-empty value, or `undefined`.
 * @function text
 * @category UI
 * @memberOf module:docaf
 */
export function text(value: string | undefined): string | undefined {
  if (value === undefined || value === null) return undefined;
  const trimmed = value.trim();
  return trimmed.length ? trimmed : undefined;
}

/**
 * @description Parses a textual default value into a typed preview value.
 * @summary Trims the input; recognizes `"true"`/`"false"` as booleans, numeric strings as
 * numbers, and matching single- or double-quoted strings as their inner text, returning other
 * non-empty strings unchanged. Returns `undefined` for `undefined` or blank input.
 * @param {string | undefined} value - The textual default value to parse.
 * @returns {unknown} The parsed boolean, number, string, or `undefined`.
 * @function parseDefault
 * @category UI
 * @memberOf module:docaf
 */
export function parseDefault(value: string | undefined): unknown {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (!trimmed.length) return undefined;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  )
    return trimmed.slice(1, -1);
  return trimmed;
}
