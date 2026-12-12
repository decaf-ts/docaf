import {
  DocsNavigationStateService,
  docsNavigationState,
} from "../../src/for-angular/runtime/DocsNavigationStateService";

const STORAGE_KEY = "docaf:nav-state:v1";

class MemoryStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.has(key) ? (this.values.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, String(value));
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  clear(): void {
    this.values.clear();
  }

  get length(): number {
    return this.values.size;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }
}

function installStorage(seed?: unknown): MemoryStorage {
  const storage = new MemoryStorage();
  if (seed !== undefined)
    storage.setItem(STORAGE_KEY, JSON.stringify(seed));
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: storage,
  });
  return storage;
}

function setLocation(location: { hash?: string; pathname?: string }): void {
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: { hash: "", pathname: "/", ...location },
  });
}

function clearGlobals(): void {
  delete (globalThis as { sessionStorage?: unknown }).sessionStorage;
  delete (globalThis as { location?: unknown }).location;
}

afterEach(() => {
  jest.useRealTimers();
  clearGlobals();
});

describe("DocsNavigationStateService", () => {
  it("hydrates expanded, collapsed and scroll state from sessionStorage", () => {
    installStorage({
      expanded: ["group:open"],
      collapsed: ["group:closed"],
      scrollTop: 128,
    });
    setLocation({ hash: "#/docs/components/DocsBrandComponent" });

    const state = new DocsNavigationStateService();

    expect(state.isExpanded("group:open")).toBe(true);
    expect(state.isCollapsed("group:closed")).toBe(true);
    expect(state.scrollTop).toBe(128);
  });

  it("persists expand/collapse and scrollTop through the debounced write", () => {
    jest.useFakeTimers();
    const storage = installStorage();
    setLocation({ hash: "#/docs/components/DocsBrandComponent" });
    const state = new DocsNavigationStateService();

    state.setExpanded("group:a", true);
    state.setExpanded("group:b", false);
    state.scrollTop = 320;

    expect(storage.getItem(STORAGE_KEY)).toBeNull();

    jest.advanceTimersByTime(200);

    expect(JSON.parse(storage.getItem(STORAGE_KEY) as string)).toEqual({
      expanded: ["group:a"],
      collapsed: ["group:b"],
      scrollTop: 320,
    });

    state.setExpanded("group:a", false);
    state.setExpanded("group:b", true);
    jest.advanceTimersByTime(200);

    const persisted = JSON.parse(storage.getItem(STORAGE_KEY) as string);
    expect(persisted.expanded).toEqual(["group:b"]);
    expect(persisted.collapsed).toEqual(["group:a"]);
    expect(state.isExpanded("group:a")).toBe(false);
    expect(state.isCollapsed("group:b")).toBe(false);
  });

  it("normalizes hash routes, pathname routes, queries and fragments", () => {
    setLocation({ hash: "#/docs/components/DocsBrandComponent" });
    const fromHash = new DocsNavigationStateService();

    expect(fromHash.currentRoute).toBe("docs/components/DocsBrandComponent");
    expect(fromHash.isActive("/docs/components/DocsBrandComponent")).toBe(true);
    expect(
      fromHash.isActive("docs/components/DocsBrandComponent")
    ).toBe(true);
    expect(fromHash.isActive("/docs/components/DocsBrandComponent/")).toBe(
      true
    );
    expect(
      fromHash.isActive("/docs/components/DocsBrandComponent?tab=api")
    ).toBe(true);
    expect(
      fromHash.isActive("/docs/components/DocsBrandComponent#members")
    ).toBe(true);
    expect(fromHash.isActive("/docs/components/DocsCodeComponent")).toBe(
      false
    );

    clearGlobals();
    setLocation({ pathname: "/docs/classes/DocsPageService/" });
    const fromPath = new DocsNavigationStateService();

    expect(fromPath.currentRoute).toBe("docs/classes/DocsPageService");
    expect(fromPath.isActive("/docs/classes/DocsPageService")).toBe(true);
    expect(fromPath.isActive("/docs/classes/Other")).toBe(false);
  });

  it("treats missing or empty routes as inactive", () => {
    setLocation({ hash: "#/docs/components/DocsBrandComponent" });
    const state = new DocsNavigationStateService();

    expect(state.isActive()).toBe(false);
    expect(state.isActive(undefined)).toBe(false);
    expect(state.isActive("")).toBe(false);
    expect(
      state.isActive("/docs/components/For%20Developers")
    ).toBe(false);
  });

  it("ignores invalid scroll offsets", () => {
    installStorage();
    setLocation({ hash: "#/" });
    const state = new DocsNavigationStateService();

    state.scrollTop = 64;
    state.scrollTop = -10;
    expect(state.scrollTop).toBe(64);
    state.scrollTop = Number.NaN;
    expect(state.scrollTop).toBe(64);
    state.scrollTop = Number.POSITIVE_INFINITY;
    expect(state.scrollTop).toBe(64);
  });

  it("survives corrupt persisted state and exposes a shared accessor", () => {
    const storage = installStorage();
    storage.setItem(STORAGE_KEY, "{not json");
    setLocation({ hash: "#/docs/components/DocsBrandComponent" });

    expect(() => new DocsNavigationStateService()).not.toThrow();
    expect(docsNavigationState()).toBe(docsNavigationState());
  });
});
