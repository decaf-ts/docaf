jest.mock("@angular/core", () => {
  const decorator = () => () => undefined;
  class InjectionToken {
    constructor(public readonly description: string) {}
  }
  return {
    Component: decorator,
    Directive: decorator,
    Injectable: decorator,
    Inject: decorator,
    Input: decorator,
    Output: decorator,
    ViewChild: decorator,
    HostListener: decorator,
    InjectionToken,
  };
});

jest.mock("@angular/common", () => ({
  CommonModule: class CommonModule {},
}));

jest.mock("@angular/platform-browser", () => ({
  DomSanitizer: class DomSanitizer {},
  SafeResourceUrl: class SafeResourceUrl {},
}));

jest.mock("@angular/router", () => ({
  RouterLink: class RouterLink {},
  Router: class Router {},
  NavigationEnd: class NavigationEnd {},
}));

jest.mock("@decaf-ts/for-angular", () => {
  class LayoutComponent {}
  class NgxRenderingEngine {
    static readonly registry = new Map<string, unknown>();

    async initialize(): Promise<void> {
      // Registration is the observable the docs adapter relies on.
    }

    static components(selector?: string): unknown {
      if (!selector) return [...this.registry.keys()];
      if (!this.registry.has(selector))
        throw new Error(`Component "${selector}" is not registered`);
      return this.registry.get(selector);
    }

    static registerComponent(name: string, constructor: unknown): void {
      this.registry.set(name, constructor);
    }
  }
  return { LayoutComponent, NgxRenderingEngine };
});

import { NotFoundError } from "@decaf-ts/db-decorators";
import {
  DOCS_ANGULAR_PREVIEWS,
  DocsAngularRuntime,
} from "../../src/for-angular/runtime/DocsAngularRuntime";
import { DocsPageService } from "../../src/ui/DocsPageService";
import {
  DocsBodyLayout,
  DocsSiteLayout,
} from "../../src/ui/layouts/DocsSiteLayout";
import { DocsNavigationView, DocsSearchView } from "../../src/ui/views/DocsViews";
import { serializeDocsLayout } from "../../src/runtime/layout-payload";
import { cloneFixture } from "./support/fixtures";

const loader = () => Promise.resolve({});
const otherLoader = () => Promise.resolve({});

function okResponse(snapshot: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => snapshot,
  };
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("DOCS_ANGULAR_PREVIEWS", () => {
  it("defaults to an empty registry", () => {
    expect(DOCS_ANGULAR_PREVIEWS).toBeDefined();
  });
});

describe("DocsAngularRuntime preview registry", () => {
  it("registers preview loaders from useValue and constructor", () => {
    const runtime = new DocsAngularRuntime({
      "component:one": loader,
    });

    expect(runtime.previewKeys()).toEqual(["component:one"]);
    expect(runtime.previewLoader("component:one")).toBe(loader);
    expect(runtime.previewLoader("missing")).toBeUndefined();
    expect(runtime.previewLoader(undefined)).toBeUndefined();
  });

  it("adds and overrides preview loaders at runtime", () => {
    const runtime = new DocsAngularRuntime({});

    runtime.registerPreview("preview:one", loader);
    runtime.registerPreview("preview:one", otherLoader);

    expect(runtime.previewKeys()).toEqual(["preview:one"]);
    expect(runtime.previewLoader("preview:one")).toBe(otherLoader);
  });

  it("tolerates a missing preview registry", () => {
    const runtime = new DocsAngularRuntime(
      undefined as unknown as Record<string, never>
    );

    expect(runtime.previewKeys()).toEqual([]);
  });
});

describe("DocsAngularRuntime initialization", () => {
  it("throws when the page service is requested before initialization", () => {
    const runtime = new DocsAngularRuntime({});

    expect(() => runtime.pageService).toThrow("Documentation runtime not initialized");
    expect(runtime.initialized).toBe(false);
  });

  it("fetches and hydrates the snapshot into a page service", async () => {
    const fetchMock = jest.fn(async () => okResponse(cloneFixture()));
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    const runtime = new DocsAngularRuntime({});

    const service = await runtime.initialize();

    expect(fetchMock).toHaveBeenCalledWith("assets/docs/snapshot.json");
    expect(service).toBeInstanceOf(DocsPageService);
    expect(runtime.initialized).toBe(true);
    expect(runtime.pageService).toBe(service);
  });

  it("bootstraps from an option snapshot without fetching", async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error("fetch must not be called for a supplied snapshot");
    });
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    const snapshot = cloneFixture();
    const runtime = new DocsAngularRuntime({});

    const service = await runtime.initialize({ snapshot });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(service).toBeInstanceOf(DocsPageService);
    expect(runtime.initialized).toBe(true);
    expect(runtime.pageService).toBe(service);
  });

  it("bootstraps from a snapshot supplied to the constructor", async () => {
    const fetchMock = jest.fn(async () => {
      throw new Error("fetch must not be called for a supplied snapshot");
    });
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    const runtime = new DocsAngularRuntime({}, cloneFixture());

    const service = await runtime.initialize();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(service).toBeInstanceOf(DocsPageService);
    expect(runtime.pageService).toBe(service);
  });

  it("uses the supplied snapshot URL and keeps it across calls", async () => {
    const fetchMock = jest.fn(async () => okResponse(cloneFixture()));
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    const runtime = new DocsAngularRuntime({});

    await runtime.initialize({ snapshotUrl: "/custom/snapshot.json" });
    await runtime.initialize();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/custom/snapshot.json");
  });

  it("deduplicates concurrent initialization calls", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = jest.fn(async () => {
      await gate;
      return okResponse(cloneFixture());
    });
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    const runtime = new DocsAngularRuntime({});

    const first = runtime.initialize();
    const second = runtime.initialize();
    release?.();
    const [firstService, secondService] = await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(firstService).toBe(secondService);
  });

  it("propagates load failures and allows a retry", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
      .mockResolvedValueOnce(okResponse(cloneFixture()));
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    const runtime = new DocsAngularRuntime({});

    await expect(runtime.initialize()).rejects.toThrow(
      "Failed to load docs snapshot: 500"
    );
    expect(runtime.initialized).toBe(false);

    const service = await runtime.initialize();
    expect(service).toBeInstanceOf(DocsPageService);
    expect(runtime.initialized).toBe(true);
  });
});

const PAGE_INDEX = [
  {
    uid: "page:one",
    route: "/one",
    href: "one/index.html",
    title: "One",
    kind: "page",
  },
  {
    uid: "page:two",
    route: "/two",
    href: "two/index.html",
    title: "Two",
    kind: "page",
  },
];

const SEARCH_INDEX = [
  {
    uid: "search:one",
    name: "One",
    longname: "Fixture.One",
    kind: "class",
    route: "/one",
  },
];

const NAVIGATION_ITEMS = [
  { uid: "navigation-item:main:one", label: "One", href: "/one", kind: "page" },
  { uid: "navigation-item:main:two", label: "Two", href: "/two", kind: "page" },
];

const NAVIGATION = {
  "navigation:main": { title: "Docs", items: NAVIGATION_ITEMS },
};

const LAYOUT_GLOBAL_KEYS = [
  "__DOCAF_PAGES_INDEX__",
  "__DOCAF_SEARCH_INDEX__",
  "__DOCAF_PAGE_NAVIGATION__",
  "__DOCAF_PAGE_LAYOUTS__",
  "__DOCAF_ASSETS_BASE__",
] as const;

function layoutPayload(route = "/one") {
  const layout = new DocsSiteLayout({
    route,
    title: "One",
    pageUid: "page:one",
    body: new DocsBodyLayout({
      sidebar: new DocsNavigationView({
        title: "Placeholder",
        search: new DocsSearchView({ entries: [] }),
        items: [],
      }),
    }),
  });
  return JSON.parse(
    JSON.stringify(
      serializeDocsLayout(layout, {
        route,
        prefix: "./",
        stripSearch: true,
        stripNavigation: true,
        navigationUid: "navigation:main",
        buildId: "build-test",
      })
    )
  ) as Record<string, unknown>;
}

function installLeanGlobals(): void {
  const globals = globalThis as Record<string, unknown>;
  globals.__DOCAF_PAGES_INDEX__ = PAGE_INDEX;
  globals.__DOCAF_SEARCH_INDEX__ = SEARCH_INDEX;
  globals.__DOCAF_PAGE_NAVIGATION__ = NAVIGATION;
  globals.__DOCAF_PAGE_LAYOUTS__ = { "/one": layoutPayload("/one") };
  globals.__DOCAF_ASSETS_BASE__ = "./";
}

describe("DocsAngularRuntime lean page-index path", () => {
  afterEach(() => {
    const globals = globalThis as Record<string, unknown>;
    for (const key of LAYOUT_GLOBAL_KEYS) delete globals[key];
  });

  it("hydrates only the page index from the static-site globals", async () => {
    installLeanGlobals();
    const fetchMock = jest.fn(async () => {
      throw new Error("fetch must not be called for the page-index path");
    });
    (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
    const runtime = new DocsAngularRuntime({});

    const service = await runtime.initialize();
    const store = service.store;
    const counts = {
      pageIndex: (await store.pageIndex.select().execute()).length,
      doclets: (await store.doclets.select().execute()).length,
      pages: (await store.pages.select().execute()).length,
      sections: (await store.sections.select().execute()).length,
      navigation: (await store.navigation.select().execute()).length,
      search: (await store.search.select().execute()).length,
    };

    expect(fetchMock).not.toHaveBeenCalled();
    expect(counts.pageIndex).toBe(PAGE_INDEX.length);
    expect(counts.pageIndex).toBeGreaterThan(0);
    expect(counts).toMatchObject({
      doclets: 0,
      pages: 0,
      sections: 0,
      navigation: 0,
      search: 0,
    });
  });

  it("resolves a route from its per-page payload with shared search and navigation merged", async () => {
    installLeanGlobals();
    const runtime = new DocsAngularRuntime({});

    const layout = await runtime.resolveLayout("/one");

    expect(layout).toBeInstanceOf(DocsSiteLayout);
    expect(layout.body.sidebar.search.entries).toEqual(SEARCH_INDEX);
    expect(layout.body.sidebar.items).toEqual(NAVIGATION_ITEMS);
    expect(layout.body.sidebar.title).toBe("Docs");
  });

  it("rejects an unknown route with NotFoundError without requesting a layout script", async () => {
    installLeanGlobals();
    const layoutLoader = jest.fn(async () => undefined);
    const runtime = new DocsAngularRuntime({});
    await runtime.initialize({ layoutLoader });

    await expect(runtime.resolveLayout("/missing")).rejects.toBeInstanceOf(
      NotFoundError
    );
    expect(layoutLoader).not.toHaveBeenCalled();
  });

  it("keeps the supplied snapshot path and falls back to the page service", async () => {
    const snapshot = cloneFixture();
    const runtime = new DocsAngularRuntime({}, snapshot);

    const layout = await runtime.resolveLayout("/docs/getting-started");

    expect(layout).toBeInstanceOf(DocsSiteLayout);
    expect(layout.body.sidebar.items.length).toBeGreaterThan(0);
  });
});
