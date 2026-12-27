import type { DocsSearchEntry } from "../views/DocsViews";
import { searchEntry } from "./docs-page-records";
import type { DocsPageContext } from "./docs-page-types";

/**
 * @description Searches the documentation search index for a term.
 * @summary Delegates to the query service's ranked search and maps the raw
 * records into renderer-neutral {@link DocsSearchEntry} view models.
 * @param {DocsPageContext} ctx - Page context providing the bound query service.
 * @param {string} term - free-text search term.
 * @param {number} [limit] - maximum number of results to return (default 50).
 * @returns {Promise<DocsSearchEntry[]>} ranked search entries matching the term.
 * @function searchEntries
 * @category UI
 * @memberOf module:docaf
 */
export async function searchEntries(
  ctx: DocsPageContext,
  term: string,
  limit = 50
): Promise<DocsSearchEntry[]> {
  const results = await ctx.queries.search(term, limit);
  return results.map((entry) => searchEntry(entry));
}

/**
 * @description Returns the pre-built search index entries used by the sidebar.
 * @summary Reads every search record, sorts by descending rank (then uid for
 * determinism) and maps them into {@link DocsSearchEntry} view models. The
 * whole index is returned so client-side filtering can reach every documented
 * symbol; result caps belong to the per-query view, not to the index itself.
 * @param {DocsPageContext} ctx - Page context providing the docs database.
 * @param {number} [limit] - optional maximum number of entries to return; when
 * omitted every indexed entry is returned.
 * @returns {Promise<DocsSearchEntry[]>} the ranked search index entries.
 * @function searchIndexEntries
 * @category UI
 * @memberOf module:docaf
 */
export async function searchIndexEntries(
  ctx: DocsPageContext,
  limit?: number
): Promise<DocsSearchEntry[]> {
  const records = await ctx.database.search.select().execute();
  const ranked = [...records]
    .sort((a, b) => (b.rank ?? 0) - (a.rank ?? 0) || a.uid.localeCompare(b.uid))
    .map((entry) => searchEntry(entry));
  return typeof limit === "number"
    ? ranked.slice(0, Math.max(0, limit))
    : ranked;
}
