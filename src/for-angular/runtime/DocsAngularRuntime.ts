import { Inject, Injectable, InjectionToken } from "@angular/core";
import { InternalError } from "@decaf-ts/db-decorators";
import {
  DOCS_LAYOUT_REGISTRY_GLOBAL,
  DOCS_NAVIGATION_REGISTRY_GLOBAL,
  canonicalDocsRoute,
  deserializeDocsLayout,
  docsLayoutScriptUrl,
  type DocsLayoutPayload,
  type DocsNavigationPayload,
} from "../../runtime/layout-payload";
import { DocsRuntime } from "../../runtime/DocsRuntime";
import type { DocsPageIndexPayloadEntry } from "../../snapshot/page-index";
import type { DocsSnapshotV1 } from "../../snapshot/records";
import { DocsPageService } from "../../ui/DocsPageService";
import type { DocsSiteLayout } from "../../ui/layouts/DocsSiteLayout";
import type { DocsSearchEntry } from "../../ui/views/DocsViews";
import type { DocsAngularPreviewSource } from "../rendering/DocsAngularComponents";

/**
 * @description Map of preview keys to preview loaders for the Angular docs runtime.
 * @summary Keys are component UIDs, preview entry names, or preview UIDs produced by the docs
 * build; values are dynamic loaders returning the Angular component class for each preview.
 * @memberOf module:docaf
 */
export type DocsAngularPreviewRegistry = Record<
  string,
  DocsAngularPreviewSource
>;

/**
 * @description Angular injection token providing the static application's preview loaders.
 * @summary Generated preview registry files assign loaders under this token in the app config.
 * Falls back to an empty registry when no loaders are provided.
 */
// Preview loaders generated for the static documentation application.
export const DOCS_ANGULAR_PREVIEWS = new InjectionToken<DocsAngularPreviewRegistry>(
  "DOCS_ANGULAR_PREVIEWS",
  { factory: () => ({}) }
);

/**
 * @description Resolves a compact per-page layout payload for a route.
 * @summary Defaults to loading `assets/docs/layouts/<key>.js` relative to the
 * runtime assets base; hosts may override it for custom transports.
 * @param {string} route - canonical documentation route.
 * @returns {Promise<unknown>} the raw layout payload, or `undefined` when absent.
 * @memberOf module:docaf
 */
export type DocsLayoutScriptLoader = (
  route: string
) => Promise<unknown | undefined>;

/**
 * @description Options for initializing the Angular docs runtime.
 * @summary The default static site boots from `__DOCAF_PAGES_INDEX__` and the
 * separate `__DOCAF_SEARCH_INDEX__` payload. A full snapshot may still be
 * supplied explicitly for tooling and non-static consumers.
 * @interface DocsAngularRuntimeOptions
 * @memberOf module:docaf
 */
export interface DocsAngularRuntimeOptions {
  /** URL of a full snapshot to fetch when neither a page index nor a snapshot is supplied. */
  snapshotUrl?: string;
  /** Full docs snapshot to bootstrap directly (tooling / non-static consumers). */
  snapshot?: DocsSnapshotV1;
  /** Compact page-index payload; defaults to the `__DOCAF_PAGES_INDEX__` global. */
  pageIndex?: DocsPageIndexPayloadEntry[];
  /** Separate search-index payload; defaults to the `__DOCAF_SEARCH_INDEX__` global. */
  searchIndex?: DocsSearchEntry[];
  /** Runtime assets base directory; defaults to `__DOCAF_ASSETS_BASE__` or `"./"`. */
  assetsBase?: string;
  /** Custom loader for per-route layout payloads, overriding script-tag loading. */
  layoutLoader?: DocsLayoutScriptLoader;
}

function readGlobal<T>(key: string): T | undefined {
  return (globalThis as Record<string, unknown>)[key] as T | undefined;
}

function injectLayoutScript(url: string): Promise<boolean> {
  if (typeof document === "undefined") return Promise.resolve(false);
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.onload = () => {
      script.remove();
      resolve(true);
    };
    script.onerror = () => {
      script.remove();
      resolve(false);
    };
    document.head.appendChild(script);
  });
}

/**
 * @description Root-scoped Angular bridge between the framework-neutral docs runtime and Angular.
 * @summary On construction it registers the Angular docs rendering elements and layouts with the
 * Decaf rendering engine and loads the preview loaders injected via {@link DOCS_ANGULAR_PREVIEWS}.
 * `initialize` boots a {@link DocsRuntime} database from the compact page index (the default
 * static path), a supplied snapshot, or a snapshot URL (tooling). `resolveLayout` renders a route
 * from its compact per-page layout payload, merging the separate search index into the sidebar,
 * and falls back to the snapshot-backed {@link DocsPageService} for tooling consumers.
 * @class DocsAngularRuntime
 */
// Root-scoped bridge between the framework-neutral docs runtime and Angular.
// The static application registers generated preview loaders here.
@Injectable({ providedIn: "root" })
export class DocsAngularRuntime {
  private readonly runtime = new DocsRuntime();
  private service?: DocsPageService;
  private readonly loaders = new Map<string, DocsAngularPreviewSource>();
  private readonly layouts = new Map<string, DocsSiteLayout>();
  private readonly pendingLayouts = new Map<
    string,
    Promise<DocsSiteLayout | undefined>
  >();
  private readonly pageRoutes = new Set<string>();
  private searchIndex: DocsSearchEntry[] = [];
  private snapshotUrl?: string;
  private assetsBase?: string;
  private layoutLoader?: DocsLayoutScriptLoader;
  private loading?: Promise<DocsPageService>;
  private registration?: Promise<void>;

  constructor(
    @Inject(DOCS_ANGULAR_PREVIEWS) previews: DocsAngularPreviewRegistry,
    private readonly suppliedSnapshot?: DocsSnapshotV1
  ) {
    for (const [key, loader] of Object.entries(previews ?? {}))
      this.loaders.set(key, loader);
    void this.ensureElements();
  }

  get pageService(): DocsPageService {
    if (!this.service)
      throw new InternalError("Documentation runtime not initialized");
    return this.service;
  }

  get initialized(): boolean {
    return this.service !== undefined;
  }

  registerPreview(key: string, loader: DocsAngularPreviewSource): void {
    this.loaders.set(key, loader);
  }

  previewLoader(key: string | undefined): DocsAngularPreviewSource | undefined {
    return key ? this.loaders.get(key) : undefined;
  }

  previewKeys(): string[] {
    return [...this.loaders.keys()];
  }

  async initialize(
    options: DocsAngularRuntimeOptions = {}
  ): Promise<DocsPageService> {
    if (this.service) return this.service;
    if (this.loading) return this.loading;
    this.snapshotUrl =
      options.snapshotUrl ?? this.snapshotUrl ?? "assets/docs/snapshot.json";
    this.assetsBase =
      options.assetsBase ??
      this.assetsBase ??
      readGlobal<string>("__DOCAF_ASSETS_BASE__") ??
      "./";
    if (options.layoutLoader) this.layoutLoader = options.layoutLoader;
    const explicitSnapshot = options.snapshot ?? this.suppliedSnapshot;
    const pageIndex =
      options.pageIndex ??
      readGlobal<DocsPageIndexPayloadEntry[]>("__DOCAF_PAGES_INDEX__");
    const searchIndex =
      options.searchIndex ??
      readGlobal<DocsSearchEntry[]>("__DOCAF_SEARCH_INDEX__");
    this.loading = (async () => {
      await this.ensureElements();
      let database;
      if (Array.isArray(pageIndex))
        for (const entry of pageIndex)
          if (entry?.route) this.pageRoutes.add(canonicalDocsRoute(entry.route));
      if (explicitSnapshot) {
        database = await this.runtime.bootstrap(explicitSnapshot);
      } else if (Array.isArray(pageIndex) && pageIndex.length) {
        database = await this.runtime.bootstrapPageIndex(pageIndex);
      } else {
        database = await this.runtime.initialize(this.snapshotUrl as string);
      }
      this.searchIndex = Array.isArray(searchIndex) ? searchIndex : [];
      this.service = new DocsPageService(database);
      return this.service;
    })();
    try {
      return await this.loading;
    } finally {
      this.loading = undefined;
    }
  }

  /**
   * @description Resolves the resolved layout for a documentation route.
   * @summary Initializes the runtime, then loads the route's compact per-page
   * layout payload (merging the shared search and navigation payloads into its
   * sidebar). When no compact payload exists for the route, falls back to the
   * snapshot-backed {@link DocsPageService} so tooling consumers keep working.
   * @param {string} path - documentation route or hash fragment.
   * @returns {Promise<DocsSiteLayout>} the resolved site layout.
   * @throws {InternalError} When the layout cannot be resolved through either path.
   */
  async resolveLayout(path: string): Promise<DocsSiteLayout> {
    await this.initialize();
    const route = canonicalDocsRoute(path);
    const layout = await this.layoutForRoute(route);
    if (layout) return layout;
    return this.pageService.resolveLayout(route);
  }

  private async layoutForRoute(
    route: string
  ): Promise<DocsSiteLayout | undefined> {
    const cached = this.layouts.get(route);
    if (cached) return cached;
    if (!this.pageRoutes.has(route)) return undefined;
    const pending = this.pendingLayouts.get(route);
    if (pending) return pending;
    const load = (async () => {
      const payload = await this.loadLayoutPayload(route);
      if (!payload) return undefined;
      const layout = deserializeDocsLayout(payload);
      this.applySharedPayloads(layout, (payload as DocsLayoutPayload)?.navigationUid);
      if (layout) this.layouts.set(route, layout);
      return layout;
    })();
    this.pendingLayouts.set(route, load);
    try {
      return await load;
    } finally {
      this.pendingLayouts.delete(route);
    }
  }

  private applySharedPayloads(
    layout: DocsSiteLayout,
    navigationUid: string | undefined
  ): void {
    const sidebar = layout?.body?.sidebar;
    if (!sidebar) return;
    if (sidebar.search) sidebar.search.entries = this.searchIndex;
    const registry = readGlobal<Record<string, DocsNavigationPayload>>(
      DOCS_NAVIGATION_REGISTRY_GLOBAL
    );
    const navigation =
      (navigationUid && registry ? registry[navigationUid] : undefined) ??
      (registry ? Object.values(registry)[0] : undefined);
    if (!navigation) return;
    if (Array.isArray(navigation.items))
      sidebar.items = navigation.items as typeof sidebar.items;
    if (navigation.title) sidebar.title = navigation.title;
  }

  private async loadLayoutPayload(
    route: string
  ): Promise<unknown | undefined> {
    const registry = readGlobal<Record<string, unknown>>(
      DOCS_LAYOUT_REGISTRY_GLOBAL
    );
    if (registry && registry[route] !== undefined) return registry[route];
    if (this.layoutLoader) return this.layoutLoader(route);
    const url = docsLayoutScriptUrl(route, this.assetsBase ?? "./");
    const loaded = await injectLayoutScript(url);
    if (!loaded) return undefined;
    const next = readGlobal<Record<string, unknown>>(
      DOCS_LAYOUT_REGISTRY_GLOBAL
    );
    return next?.[route];
  }

  private ensureElements(): Promise<void> {
    if (!this.registration) {
      this.registration = (async () => {
        const { registerAngularDocsElements, registerAngularDocsLayouts } =
          await import("../rendering/AngularDocsRendererAdapter");
        registerAngularDocsElements();
        registerAngularDocsLayouts();
      })();
    }
    return this.registration;
  }
}
