import type { DocsDatabase } from "../../database/DocsDatabase";
import type { DocsQueryService } from "../../query/DocsQueryService";

/**
 * @description Configuration options for the documentation page service.
 * @summary Allows callers to override the navigation set used to build the
 * sidebar. When neither a page record nor this option provides a navigation
 * UID, the service falls back to the "navigation:main" navigation record.
 * @interface DocsPageServiceOptions
 * @category UI
 * @memberOf module:docaf
 */
export interface DocsPageServiceOptions {
  /** Fallback navigation record uid used when a page does not declare its own. */
  navigationUid?: string;
}

/**
 * @description Shared dependencies passed to the page-layout helper functions.
 * @summary Bundles the docs database, a query service bound to it, and the resolved page
 * service options so each internal helper can load pages, doclets, navigation, previews, and
 * search records without constructing its own services.
 * @interface DocsPageContext
 * @category UI
 * @memberOf module:docaf
 */
export interface DocsPageContext {
  /** Docs database the helpers read models from. */
  database: DocsDatabase;
  /** Query service bound to the same database for lookup queries. */
  queries: DocsQueryService;
  /** Resolved page service options, including the fallback navigation uid. */
  options: DocsPageServiceOptions;
}
