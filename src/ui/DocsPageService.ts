import { InternalError, NotFoundError } from "@decaf-ts/db-decorators";
import type { DocsDatabase } from "../database/DocsDatabase";
import {
  DocComponentEventModel,
  DocComponentModel,
  DocComponentPropertyModel,
  DocPageModel,
} from "../models";
import { DocsQueryService } from "../query/DocsQueryService";
import type { DocsSiteLayout } from "./layouts/DocsSiteLayout";
import type {
  DocsComponentViewEntry,
  DocsSearchEntry,
} from "./views/DocsViews";
import { DocsSearchView } from "./views/DocsViews";
import { layoutFor as resolvePageLayout } from "./pages/docs-page-content";
import { searchEntries, searchIndexEntries } from "./pages/docs-page-search";
import type {
  DocsPageContext,
  DocsPageServiceOptions,
} from "./pages/docs-page-types";
import { byOrderThenUid, normalizeRoute } from "./pages/docs-page-utils";

export type { DocsPageServiceOptions } from "./pages/docs-page-types";

/**
 * @description Renderer-neutral service that resolves a documentation route
 * into a complete nested layout model graph.
 * @summary DocsPageService resolves a route to a DocPageModel, then composes
 * the full view/layout graph (site header, footer, sidebar navigation, table
 * of contents, breadcrumbs, and a kind-specific page layout) from the docs
 * database. Every rendering target consumes the same graph, so all renderers
 * produce identical output from the same snapshot. The service keeps the public
 * API and delegates layout composition, search, record lookups, previews, and
 * route normalization to the internal modules under `pages/`.
 * @class DocsPageService
 * @param {DocsDatabase} database - docs database the service reads models from.
 * @param {DocsPageServiceOptions} options - optional service configuration.
 * @example
 * const service = new DocsPageService(database);
 * const layout = await service.resolveLayout("/components/button");
 * @category UI
 */
// Renderer-neutral page service. It resolves a route to a complete nested
// Decaf layout model graph; every rendering target consumes the same graph.
export class DocsPageService {
  private readonly queries: DocsQueryService;
  private readonly context: DocsPageContext;

  constructor(
    private readonly database: DocsDatabase,
    private readonly options: DocsPageServiceOptions = {}
  ) {
    this.queries = new DocsQueryService(database);
    this.context = { database, queries: this.queries, options: this.options };
  }

  /**
   * @description Exposes the underlying docs database.
   * @summary Convenience accessor for renderers or services that need to query
   * the same snapshot the page service reads from, without a second reference.
   * @returns {DocsDatabase} the database this service was built with.
   */
  get store(): DocsDatabase {
    return this.database;
  }

  /**
   * @description Resolves a raw path to the page record serving it.
   * @summary Normalizes the path with the canonical route rules, then resolves
   * a direct page-route match, then a route record mapping, and finally the
   * "home" page when the path is the site root. Any other unresolved route
   * throws so the host can render its not-found view.
   * @param {string} path - raw route or URL path (hash and query are ignored).
   * @returns {Promise<DocPageModel>} the page record serving the normalized route.
   * @throws {NotFoundError} when no page serves the normalized route.
   */
  async resolvePage(path: string): Promise<DocPageModel> {
    const route = normalizeRoute(path);
    const direct = await this.queries.findPageByRoute(route);
    if (direct.length) return direct[0];

    const routeRecord = await this.queries.findRoute(route);
    if (routeRecord.length) {
      const page = await this.queries.findPageByUid(routeRecord[0].pageUid);
      if (page.length) return page[0];
    }

    const pages = await this.database.pages.select().execute();
    const home = pages
      .filter((page) => page.kind === "home")
      .sort(byOrderThenUid)[0];
    if (route === "/" && home) return home;
    throw new NotFoundError(`No documentation page matches route "${route}"`);
  }

  /**
   * @description Resolves a raw path to the full nested layout graph for rendering.
   * @summary Convenience composition of {@link DocsPageService.resolvePage} and
   * {@link DocsPageService.layoutFor}: resolves which page serves the path and
   * then builds the complete site layout for it.
   * @param {string} path - raw route or URL path to resolve.
   * @returns {Promise<DocsSiteLayout>} the complete nested layout for the route.
   */
  async resolveLayout(path: string): Promise<DocsSiteLayout> {
    const page = await this.resolvePage(path);
    return this.layoutFor(page);
  }

  /**
   * @description Composes the complete nested layout graph for a known page.
   * @summary Loads the manifest, sidebar navigation, root doclet, sections and
   * search index from the database, then assembles the site chrome (header,
   * footer, sidebar, table of contents) and the kind-specific content layout
   * chosen by {@link contentFor}.
   * @mermaid
   * sequenceDiagram
   *   autonumber
   *   participant C as Renderer
   *   participant S as DocsPageService
   *   participant Q as DocsQueryService
   *   participant D as DocsDatabase
   *   C->>S: layoutFor(page)
   *   activate S
   *   S->>D: manifest / navigation / sections / search
   *   activate D
   *   D-->>S: models
   *   deactivate D
   *   S->>Q: findDocletByUid / findNavigation
   *   activate Q
   *   Q-->>S: records
   *   deactivate Q
   *   S-->>C: DocsSiteLayout
   *   deactivate S
   * @param {DocPageModel} page - the page record to compose the layout for.
   * @returns {Promise<DocsSiteLayout>} the complete site layout graph.
   */
  async layoutFor(page: DocPageModel): Promise<DocsSiteLayout> {
    return resolvePageLayout(this.context, page);
  }

  /**
   * @description Searches the documentation search index for a term.
   * @summary Delegates to the query service's ranked search and maps the raw
   * records into renderer-neutral {@link DocsSearchEntry} view models.
   * @param {string} term - free-text search term.
   * @param {number} [limit] - maximum number of results to return (default 50).
   * @returns {Promise<DocsSearchEntry[]>} ranked search entries matching the term.
   */
  async search(term: string, limit = 50): Promise<DocsSearchEntry[]> {
    return searchEntries(this.context, term, limit);
  }

  /**
   * @description Returns the pre-built search index entries used by the sidebar.
   * @summary Reads every search record, sorts by descending rank (then uid for
   * determinism) and maps them into {@link DocsSearchEntry} view models. The
   * whole index is returned so client-side filtering can reach every documented
   * symbol; result caps belong to the per-query view, not to the index itself.
   * @param {number} [limit] - optional maximum number of entries to return; when
   * omitted every indexed entry is returned.
   * @returns {Promise<DocsSearchEntry[]>} the ranked search index entries.
   */
  async searchIndex(limit?: number): Promise<DocsSearchEntry[]> {
    return searchIndexEntries(this.context, limit);
  }
}

/**
 * @description Wraps search index entries in a DocsSearchView model.
 * @summary Convenience factory for the search view embedded in the sidebar
 * navigation; the given entries are passed through unchanged.
 * @param {DocsSearchEntry[]} entries - ranked search index entries to expose.
 * @returns {DocsSearchView} a search view model carrying the given entries.
 * @function buildSearchView
 * @category UI
 * @memberOf module:docaf
 */
export function buildSearchView(entries: DocsSearchEntry[]): DocsSearchView {
  return new DocsSearchView({ entries });
}

/**
 * @description Builds the plain, serializable view record for a documented component.
 * @summary Maps a DocComponentModel together with its property and event models
 * into a DocsComponentViewEntry: properties become "input" rows and events carry
 * their payload type text. Used to feed the DocsComponentView model.
 * @param {DocComponentModel} component - the component record to describe.
 * @param {DocComponentPropertyModel[]} properties - input properties of the component.
 * @param {DocComponentEventModel[]} events - output events of the component.
 * @returns {DocsComponentViewEntry} the renderer-independent component view record.
 * @function componentView
 * @category UI
 * @memberOf module:docaf
 */
export function componentView(
  component: DocComponentModel,
  properties: DocComponentPropertyModel[],
  events: DocComponentEventModel[]
): DocsComponentViewEntry {
  return {
    uid: component.uid,
    name: component.name,
    selector: component.selector,
    framework: component.framework,
    properties: properties.map((property) => ({
      name: property.name,
      alias: property.alias,
      kind: "input",
      typeText: property.typeText,
      required: property.required,
      optional: property.optional,
      defaultValue: property.defaultValue,
      description: property.description,
    })),
    events: events.map((event) => ({
      name: event.name,
      payloadTypeText: event.payloadTypeText,
      description: event.description,
    })),
  };
}

/**
 * @description Normalizes an arbitrary path into a canonical documentation route.
 * @summary Keeps only the fragment after the last "#" (route records store
 * their anchor as a fragment), then strips any query string, prefixes a
 * leading "/" and removes trailing slashes. An empty or falsy path normalizes
 * to "/".
 * @param {string} path - raw route or URL path to normalize.
 * @returns {string} the canonical documentation route.
 * @function normalizeDocsRoute
 * @category UI
 * @memberOf module:docaf
 */
export function normalizeDocsRoute(path: string): string {
  return normalizeRoute(path);
}

/**
 * @description Asserts that a path normalizes to a rooted documentation route.
 * @summary Normalizes the given path with normalizeDocsRoute and returns the
 * resulting route. If the normalized route is not rooted at "/", an
 * InternalError is thrown; this serves as a defensive guard for callers that
 * require a guaranteed absolute route.
 * @param {string} path - raw route to validate and normalize.
 * @returns {string} the normalized, "/"-rooted documentation route.
 * @throws {InternalError} when the normalized route is not rooted at "/".
 * @function assertDocsPageRoute
 * @category UI
 * @memberOf module:docaf
 */
export function assertDocsPageRoute(path: string): string {
  const route = normalizeRoute(path);
  if (!route.startsWith("/"))
    throw new InternalError(`Invalid documentation route: ${path}`);
  return route;
}
