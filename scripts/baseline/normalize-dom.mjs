/**
 * Deterministic DOM normalization for the docaf zero-plugin baseline.
 *
 * The captured `docs-root` element is reduced to a form that is stable across
 * rebuilds and machines while still preserving the rendered structure and text
 * D3 needs to diff:
 *  - Angular scope attributes (`_ngcontent-*`, `_nghost-*`) are removed: their
 *    numeric suffixes are compilation ids and shift whenever components change.
 *  - `ng-version` is removed: it is framework provenance, not docs structure.
 *  - Random renderer ids (`NgxPageDirective-<token>`) are renumbered in
 *    document order so repeated renderers stay distinct but reproducible.
 *  - HTML comments are removed (Angular emits `<!--container-->` markers).
 *
 * Text and semantic attributes are left untouched, so a real DOM change still
 * produces a diff. See scripts/baseline/README.md.
 */

const DECAF_RENDERER_ID =
  /(<(?:ngx-decaf-renderer|ngx-decaf-component-renderer|ngx-decaf-model-renderer)\b[^>]*?)\sid="[^"]*"/g;
const ANGULAR_SCOPE_ATTRIBUTE =
  /\s+(?:_ngcontent|_nghost)-[A-Za-z0-9-]+(?:="[^"]*")?/g;
const NG_VERSION_ATTRIBUTE = /\s+ng-version="[^"]*"/g;
const HTML_COMMENT = /<!--[\s\S]*?-->/g;

function canonicalizeRendererIds(html) {
  let order = 0;
  return html.replace(
    DECAF_RENDERER_ID,
    (match, prefix) => `${prefix} id="NgxPageDirective-${order++}"`
  );
}

/**
 * Normalizes a captured `docs-root` outerHTML string.
 * @param {string} html Raw outerHTML from the browser.
 * @returns {string} Normalized HTML ending in a single newline.
 */
export function normalizeDocsRoot(html) {
  if (typeof html !== "string" || html.length === 0)
    throw new Error("normalizeDocsRoot received an empty DOM capture");
  let normalized = html.replace(/\r\n?/g, "\n");
  normalized = normalized.replace(HTML_COMMENT, "");
  normalized = normalized.replace(ANGULAR_SCOPE_ATTRIBUTE, "");
  normalized = normalized.replace(NG_VERSION_ATTRIBUTE, "");
  normalized = canonicalizeRendererIds(normalized);
  normalized = normalized.trim();
  return `${normalized}\n`;
}
