import { ConflictError } from "@decaf-ts/db-decorators";
import type { DocsDatabase } from "../database/DocsDatabase";
import { DocPageIndexModel } from "../models";

/**
 * @description Portable payload of one page-index record.
 * @summary The serialized form written to the generated `pages.js` data script
 * and consumed by {@link hydrateDocsPageIndex}. Mirrors the fields of
 * {@link DocPageIndexModel}.
 * @interface DocsPageIndexPayloadEntry
 * @memberOf module:docaf
 */
export interface DocsPageIndexPayloadEntry {
  uid: string;
  route: string;
  href: string;
  title: string;
  kind: string;
  breadcrumbs?: string[];
  anchors?: string[];
  tokens?: string[];
  order?: number;
}

function toModel(entry: DocsPageIndexPayloadEntry): DocPageIndexModel {
  return new DocPageIndexModel({
    uid: entry.uid,
    route: entry.route,
    href: entry.href,
    title: entry.title,
    kind: entry.kind,
    breadcrumbs: entry.breadcrumbs ?? [],
    anchors: entry.anchors ?? [],
    tokens: entry.tokens ?? [],
    ...(entry.order === undefined ? {} : { order: entry.order }),
  });
}

/**
 * @description Bulk-hydrates the lightweight page index into a docs database.
 * @summary Injects every page-index record in a single `createAll` pass on a
 * fresh database; when records already exist (a repeated hydration) it detects
 * the existing ids with one select and uses bulk `createAll`/`updateAll`. This
 * replaces the per-record sequential read-then-write path used for the full
 * snapshot and keeps the runtime `RamAdapter` limited to page links + metadata.
 * @param {DocsDatabase} database - docs database whose `pageIndex` repository is filled.
 * @param {DocsPageIndexPayloadEntry[]} entries - page-index records to inject.
 * @returns {Promise<number>} the number of records injected.
 * @function hydrateDocsPageIndex
 * @memberOf module:docaf
 */
export async function hydrateDocsPageIndex(
  database: DocsDatabase,
  entries: DocsPageIndexPayloadEntry[]
): Promise<number> {
  if (!entries.length) return 0;
  await database.initialize();
  const models = entries
    .map(toModel)
    .sort((a, b) => a.uid.localeCompare(b.uid));
  const repository = database.pageIndex;
  try {
    await repository.createAll(models);
    return models.length;
  } catch (error) {
    if (!(error instanceof ConflictError)) throw error;
  }
  const existing = await repository.select().execute();
  const existingIds = new Set(existing.map((record) => record.uid));
  const creates = models.filter((model) => !existingIds.has(model.uid));
  const updates = models.filter((model) => existingIds.has(model.uid));
  if (creates.length) await repository.createAll(creates);
  if (updates.length) await repository.updateAll(updates);
  return models.length;
}
