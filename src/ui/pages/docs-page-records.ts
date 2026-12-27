import { NotFoundError } from "@decaf-ts/db-decorators";
import {
  DocComponentModel,
  DocExampleModel,
  DocManifestModel,
  DocPageModel,
  DocSectionModel,
  DocSignatureModel,
  DocSourceModel,
  DocletModel,
} from "../../models";
import {
  DocsExampleEntry,
  DocsMemberEntry,
  DocsParameterEntry,
  DocsReturnEntry,
  DocsSearchEntry,
  DocsSourceViewEntry,
} from "../views/DocsViews";
import type { DocsPageContext } from "./docs-page-types";
import { byOrderThenUid, text } from "./docs-page-utils";

/**
 * @description Loads the first manifest record from the docs database.
 * @summary Reads all manifest records, sorts them with {@link byOrderThenUid}, and returns the
 * first one, or `undefined` when the snapshot has no manifest.
 * @param {DocsPageContext} ctx - Page context providing the docs database.
 * @returns {Promise<DocManifestModel | undefined>} The primary manifest record, or `undefined`.
 * @function manifest
 * @category UI
 * @memberOf module:docaf
 */
export async function manifest(
  ctx: DocsPageContext
): Promise<DocManifestModel | undefined> {
  const manifests = await ctx.database.manifests.select().execute();
  return manifests.sort(byOrderThenUid)[0];
}

/**
 * @description Resolves the root (non-member) doclet documented by a page.
 * @summary Iterates the page's `docletUids` and returns the first doclet that has no
 * `memberofUid` (a top-level declaration). When every doclet is a member, falls back to the
 * first doclet resolved from the page's first uid, or `undefined` when the page lists none.
 * @param {DocsPageContext} ctx - Page context providing the query service.
 * @param {DocPageModel} page - The page whose root doclet is resolved.
 * @returns {Promise<DocletModel | undefined>} The page's root doclet, or `undefined`.
 * @function pageRootDoclet
 * @category UI
 * @memberOf module:docaf
 */
export async function pageRootDoclet(
  ctx: DocsPageContext,
  page: DocPageModel
): Promise<DocletModel | undefined> {
  for (const uid of page.docletUids) {
    const found = await ctx.queries.findDocletByUid(uid);
    const doclet = found[0];
    if (doclet && !doclet.memberofUid) return doclet;
  }
  const first = page.docletUids[0];
  if (!first) return undefined;
  const found = await ctx.queries.findDocletByUid(first);
  return found[0];
}

/**
 * @description Loads a page's section records in display order.
 * @summary Reads each uid from `page.sectionUids`, ignoring missing sections
 * (`NotFoundError`) while rethrowing other errors, and returns the loaded sections sorted with
 * {@link byOrderThenUid}.
 * @param {DocsPageContext} ctx - Page context providing the docs database.
 * @param {DocPageModel} page - The page whose sections are loaded.
 * @returns {Promise<DocSectionModel[]>} The ordered section records.
 * @function sections
 * @category UI
 * @memberOf module:docaf
 */
export async function sections(
  ctx: DocsPageContext,
  page: DocPageModel
): Promise<DocSectionModel[]> {
  const sections: DocSectionModel[] = [];
  for (const uid of page.sectionUids) {
    try {
      sections.push(await ctx.database.sections.read(uid));
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return sections.sort(byOrderThenUid);
}

/**
 * @description Resolves the first doclet that exists among the given uids.
 * @summary Queries each uid in order through the query service and returns the first doclet
 * found, or `undefined` when none of the uids resolve.
 * @param {DocsPageContext} ctx - Page context providing the query service.
 * @param {string[]} uids - Candidate doclet uids in priority order.
 * @returns {Promise<DocletModel | undefined>} The first resolved doclet, or `undefined`.
 * @function firstDoclet
 * @category UI
 * @memberOf module:docaf
 */
export async function firstDoclet(
  ctx: DocsPageContext,
  uids: string[]
): Promise<DocletModel | undefined> {
  for (const uid of uids) {
    const found = await ctx.queries.findDocletByUid(uid);
    if (found[0]) return found[0];
  }
  return undefined;
}

/**
 * @description Builds member table entries for a list of doclet uids.
 * @summary Resolves each uid to its doclet (skipping unresolved uids), loads its signature text
 * via {@link signatureFor}, and maps it to a {@link DocsMemberEntry} carrying name, kind,
 * signature, description (falling back to summary), anchor, access, and static flag. Entries are
 * returned sorted alphabetically by name.
 * @param {DocsPageContext} ctx - Page context providing the database and queries.
 * @param {string[]} uids - Doclet uids to render as members.
 * @returns {Promise<DocsMemberEntry[]>} The sorted member entries.
 * @function members
 * @category UI
 * @memberOf module:docaf
 */
export async function members(
  ctx: DocsPageContext,
  uids: string[]
): Promise<DocsMemberEntry[]> {
  const members: DocsMemberEntry[] = [];
  for (const uid of uids) {
    const found = await ctx.queries.findDocletByUid(uid);
    const doclet = found[0];
    if (!doclet) continue;
    const signature = await signatureFor(ctx, doclet);
    members.push({
      uid: doclet.uid,
      name: doclet.name,
      kind: doclet.kind,
      signature: signature?.signatureText,
      description: text(doclet.description) ?? text(doclet.summary),
      route: undefined,
      anchor: doclet.anchor,
      access: doclet.access,
      static: Boolean(doclet.metadata?.static === "true"),
    });
  }
  return members.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * @description Loads the first available signature record for a doclet.
 * @summary Reads each uid in `doclet.signatureIds` in order, skipping missing signature records
 * (`NotFoundError`) while rethrowing other errors, and returns the first resolved signature.
 * @param {DocsPageContext} ctx - Page context providing the docs database.
 * @param {DocletModel} doclet - The doclet whose signature is resolved.
 * @returns {Promise<DocSignatureModel | undefined>} The first signature record, or `undefined`.
 * @function signatureFor
 * @category UI
 * @memberOf module:docaf
 */
export async function signatureFor(
  ctx: DocsPageContext,
  doclet: DocletModel
): Promise<DocSignatureModel | undefined> {
  for (const uid of doclet.signatureIds ?? []) {
    try {
      return await ctx.database.signatures.read(uid);
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return undefined;
}

/**
 * @description Builds parameter entries for a signature.
 * @summary Returns an empty array when the signature is undefined. Otherwise reads each uid in
 * `signature.parameterIds` in order, skipping missing parameter records (`NotFoundError`) while
 * rethrowing other errors, and maps each to a {@link DocsParameterEntry} with name, type text,
 * optional/rest flags, default value, and description.
 * @param {DocsPageContext} ctx - Page context providing the docs database.
 * @param {DocSignatureModel | undefined} signature - The signature whose parameters are loaded.
 * @returns {Promise<DocsParameterEntry[]>} The parameter entries in declaration order.
 * @function parametersFor
 * @category UI
 * @memberOf module:docaf
 */
export async function parametersFor(
  ctx: DocsPageContext,
  signature: DocSignatureModel | undefined
): Promise<DocsParameterEntry[]> {
  if (!signature) return [];
  const entries: DocsParameterEntry[] = [];
  for (const uid of signature.parameterIds ?? []) {
    try {
      const parameter = await ctx.database.parameters.read(uid);
      entries.push({
        uid: parameter.uid,
        name: parameter.name,
        typeText: parameter.typeText,
        optional: parameter.optional,
        rest: parameter.rest,
        defaultValue: parameter.defaultValue,
        description: parameter.description,
      });
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return entries;
}

/**
 * @description Builds return entries for a signature's documented return and yield records.
 * @summary Returns an empty array when the signature is undefined. Otherwise reads the
 * signature's `returnId` and `yieldId` (when present), skipping missing return records
 * (`NotFoundError`) while rethrowing other errors, and maps each to a {@link DocsReturnEntry}
 * with role, type text, description, nullability, and element type text.
 * @param {DocsPageContext} ctx - Page context providing the docs database.
 * @param {DocSignatureModel | undefined} signature - The signature whose returns are loaded.
 * @returns {Promise<DocsReturnEntry[]>} The return entries in `[return, yield]` order.
 * @function returnsFor
 * @category UI
 * @memberOf module:docaf
 */
export async function returnsFor(
  ctx: DocsPageContext,
  signature: DocSignatureModel | undefined
): Promise<DocsReturnEntry[]> {
  if (!signature) return [];
  const entries: DocsReturnEntry[] = [];
  for (const uid of [signature.returnId, signature.yieldId]) {
    if (!uid) continue;
    try {
      const returned = await ctx.database.returns.read(uid);
      entries.push({
        uid: returned.uid,
        role: returned.role,
        typeText: returned.typeText,
        description: returned.description,
        nullable: returned.nullable,
        elementTypeText: returned.elementTypeText,
      });
    } catch (error) {
      if (!(error instanceof NotFoundError)) throw error;
    }
  }
  return entries;
}

/**
 * @description Loads the example entries attached to a list of doclets.
 * @summary Resolves each uid to its doclet (skipping unresolved uids), reads each example uid
 * from `doclet.exampleIds` (skipping missing example records while rethrowing other errors),
 * and maps them with {@link exampleEntry}.
 * @param {DocsPageContext} ctx - Page context providing the database and queries.
 * @param {string[]} uids - Doclet uids whose examples are collected.
 * @returns {Promise<DocsExampleEntry[]>} The collected example entries in discovery order.
 * @function examples
 * @category UI
 * @memberOf module:docaf
 */
export async function examples(
  ctx: DocsPageContext,
  uids: string[]
): Promise<DocsExampleEntry[]> {
  const examples: DocsExampleEntry[] = [];
  for (const uid of uids) {
    const found = await ctx.queries.findDocletByUid(uid);
    const doclet = found[0];
    if (!doclet) continue;
    for (const exampleUid of doclet.exampleIds ?? []) {
      try {
        const example = await ctx.database.examples.read(exampleUid);
        examples.push(exampleEntry(example));
      } catch (error) {
        if (!(error instanceof NotFoundError)) throw error;
      }
    }
  }
  return examples;
}

/**
 * @description Maps an example model into a renderer-neutral example entry.
 * @param {DocExampleModel} example - The example record to map.
 * @returns {DocsExampleEntry} The example entry carrying uid, caption, code, and language.
 * @function exampleEntry
 * @category UI
 * @memberOf module:docaf
 */
export function exampleEntry(example: DocExampleModel): DocsExampleEntry {
  return {
    uid: example.uid,
    caption: example.caption,
    code: example.code,
    language: example.language,
  };
}

/**
 * @description Resolves the component record documented by a page, if any.
 * @summary Finds the page's root doclet, returns `undefined` when it has no `componentId`, and
 * otherwise queries the component by that uid and returns the first match.
 * @param {DocsPageContext} ctx - Page context providing the queries.
 * @param {DocPageModel} page - The page whose component is resolved.
 * @returns {Promise<DocComponentModel | undefined>} The component record, or `undefined`.
 * @function componentForPage
 * @category UI
 * @memberOf module:docaf
 */
export async function componentForPage(
  ctx: DocsPageContext,
  page: DocPageModel
): Promise<DocComponentModel | undefined> {
  const root = await pageRootDoclet(ctx, page);
  if (!root?.componentId) return undefined;
  const found = await ctx.queries.findComponentByUid(root.componentId);
  return found[0];
}

/**
 * @description Builds member rows for a component's inputs or outputs.
 * @summary When `inputs` is true, filters component property records by the component uid,
 * sorts them with {@link byOrderThenUid}, and maps each to a {@link DocsMemberEntry} whose name
 * includes the alias when present, kind is the property kind, signature is its type text, and
 * access is `"required"` for required properties. Otherwise filters component events by the
 * component uid, sorts them, and maps each to an output row using the event payload type as the
 * signature.
 * @param {DocsPageContext} ctx - Page context providing the docs database.
 * @param {DocComponentModel} component - The component whose rows are built.
 * @param {boolean} inputs - True for input property rows, false for output event rows.
 * @returns {Promise<DocsMemberEntry[]>} The ordered component member rows.
 * @function componentRows
 * @category UI
 * @memberOf module:docaf
 */
export async function componentRows(
  ctx: DocsPageContext,
  component: DocComponentModel,
  inputs: boolean
): Promise<DocsMemberEntry[]> {
  if (inputs) {
    const properties = await ctx.database.componentProperties
      .select()
      .execute();
    return properties
      .filter((property) => property.componentUid === component.uid)
      .sort(byOrderThenUid)
      .map((property) => ({
        uid: property.uid,
        name: property.alias
          ? `${property.name} (${property.alias})`
          : property.name,
        kind: property.kind,
        signature: property.typeText,
        description: property.description,
        access: property.required ? "required" : undefined,
      }));
  }
  const events = await ctx.database.componentEvents.select().execute();
  return events
    .filter((event) => event.componentUid === component.uid)
    .sort(byOrderThenUid)
    .map((event) => ({
      uid: event.uid,
      name: event.name,
      kind: "output",
      signature: event.payloadTypeText,
      description: event.description,
    }));
}

/**
 * @description Resolves the source location for a doclet.
 * @summary Returns a `{ fileName: "unknown" }` placeholder when the doclet is missing or has no
 * `sourceId`, or when the source record is missing (`NotFoundError`). Rethrows other errors and
 * otherwise maps the loaded source record with {@link sourceEntry}.
 * @param {DocsPageContext} ctx - Page context providing the docs database.
 * @param {DocletModel | undefined} doclet - The doclet whose source is resolved.
 * @returns {Promise<DocsSourceViewEntry>} The resolved source entry or the unknown placeholder.
 * @function sourceFor
 * @category UI
 * @memberOf module:docaf
 */
export async function sourceFor(
  ctx: DocsPageContext,
  doclet: DocletModel | undefined
): Promise<DocsSourceViewEntry> {
  if (!doclet?.sourceId)
    return {
      fileName: "unknown",
    };
  try {
    const source = await ctx.database.sources.read(doclet.sourceId);
    return sourceEntry(source);
  } catch (error) {
    if (!(error instanceof NotFoundError)) throw error;
    return { fileName: "unknown" };
  }
}

/**
 * @description Maps a source model into a renderer-neutral source view entry.
 * @param {DocSourceModel} source - The source record to map.
 * @returns {DocsSourceViewEntry} The source entry with file name, location, and repository.
 * @function sourceEntry
 * @category UI
 * @memberOf module:docaf
 */
export function sourceEntry(source: DocSourceModel): DocsSourceViewEntry {
  return {
    fileName: source.fileName,
    line: source.line,
    column: source.column,
    repository: source.repository,
  };
}

/**
 * @description Maps a search record into a renderer-neutral search entry.
 * @summary Copies the identifying and ranking fields (uid, name, longname, kind, summary,
 * route, anchor, rank) used by the search UI.
 * @param {{ uid: string; name: string; longname: string; kind: string; summary?: string; route?: string; anchor?: string; rank?: number }} entry
 * - The raw search record (or compatible view object) to map.
 * @returns {DocsSearchEntry} The mapped search entry.
 * @function searchEntry
 * @category UI
 * @memberOf module:docaf
 */
export function searchEntry(entry: {
  uid: string;
  name: string;
  longname: string;
  kind: string;
  summary?: string;
  route?: string;
  anchor?: string;
  rank?: number;
}): DocsSearchEntry {
  return {
    uid: entry.uid,
    name: entry.name,
    longname: entry.longname,
    kind: entry.kind,
    summary: entry.summary,
    route: entry.route,
    anchor: entry.anchor,
    rank: entry.rank,
  };
}
