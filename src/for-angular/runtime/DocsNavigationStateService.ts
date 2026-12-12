// Persisted sidebar state so the user's menu location survives page changes,
// full document navigations, deep links, and back/forward. One module-level
// store is shared by the recursive nav tree and the sidebar wrapper without
// requiring Angular DI, which keeps the docs components usable standalone
// (unit tests, Storybook) as well as inside the generated application.
const STORAGE_KEY = "docaf:nav-state:v1";
const SAVE_DELAY = 150;

/**
 * @description Persisted shape of the shared navigation state.
 * @summary Mirrors the in-memory disclosure sets and scroll offset that are
 * written to sessionStorage under {@link STORAGE_KEY}.
 * @interface PersistedNavigationState
 * @memberOf module:docaf
 */
interface PersistedNavigationState {
  expanded: string[];
  collapsed: string[];
  scrollTop: number;
}

/**
 * @description Root-scoped store for the documentation sidebar's location.
 * @summary Remembers which navigation groups the user opened or closed and how
 * far the sidebar was scrolled, and mirrors the state into sessionStorage so it
 * survives page changes, full document navigations, deep links, and
 * back/forward. The active route is read from the location hash (the generated
 * site uses hash routing) or the pathname. A single module-level instance is
 * shared by the nav tree and sidebar through {@link docsNavigationState}, so the
 * docs components stay usable standalone (unit tests, Storybook) without Angular
 * dependency injection.
 * @class DocsNavigationStateService
 * @memberOf module:docaf
 */
export class DocsNavigationStateService {
  private readonly expanded = new Set<string>();
  private readonly collapsed = new Set<string>();
  private scrollTopValue = 0;
  private hydrated = false;
  private saveTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.hydrate();
  }

  /**
   * @description The canonical route currently being viewed.
   * @summary Derived from the location hash (hash routing) or pathname, with
   * leading/trailing slashes normalized for comparison.
   * @returns {string} the current normalized route.
   */
  get currentRoute(): string {
    return this.routeFromLocation();
  }

  /**
   * @description Tests whether a route is the page currently being viewed.
   * @param {string} [route] - route to compare; empty values never match.
   * @returns {boolean} `true` when the route resolves to the current page.
   */
  isActive(route?: string): boolean {
    if (!route) return false;
    return normalizeRoute(route) === this.currentRoute;
  }

  /**
   * @description Whether a navigation group was explicitly opened by the user.
   * @param {string} uid - navigation item uid.
   * @returns {boolean} `true` when the group is marked expanded.
   */
  isExpanded(uid: string): boolean {
    return this.expanded.has(uid);
  }

  /**
   * @description Whether a navigation group was explicitly closed by the user.
   * @param {string} uid - navigation item uid.
   * @returns {boolean} `true` when the group is marked collapsed.
   */
  isCollapsed(uid: string): boolean {
    return this.collapsed.has(uid);
  }

  /**
   * @description Records the open/closed state of a navigation group.
   * @summary Updates the mutually exclusive expanded/collapsed sets and schedules
   * a debounced persist so the choice survives navigation.
   * @param {string} uid - navigation item uid.
   * @param {boolean} open - `true` to expand the group, `false` to collapse it.
   * @returns {void}
   */
  setExpanded(uid: string, open: boolean): void {
    if (open) {
      this.collapsed.delete(uid);
      this.expanded.add(uid);
    } else {
      this.expanded.delete(uid);
      this.collapsed.add(uid);
    }
    this.schedulePersist();
  }

  /**
   * @description The shared sidebar scroll offset, in pixels.
   * @summary Set by the sidebar as the user scrolls and restored after page
   * changes. Assigning a value ignores non-finite and negative inputs and
   * schedules a debounced sessionStorage persist so rapid scroll events do not
   * thrash storage.
   * @returns {number} the saved scroll offset (0 when unknown).
   */
  get scrollTop(): number {
    return this.scrollTopValue;
  }

  // Setter intentionally shares the getter's doclet: documenting both accessor
  // halves duplicates the member longname and collides the generated link id.
  set scrollTop(value: number) {
    if (!Number.isFinite(value) || value < 0) return;
    this.scrollTopValue = value;
    this.schedulePersist();
  }

  private routeFromLocation(): string {
    const location = (
      globalThis as { location?: { hash?: string; pathname?: string } }
    ).location;
    if (!location) return normalizeRoute("");
    const hash = location.hash ?? "";
    if (hash.startsWith("#/")) return normalizeRoute(hash.slice(1));
    if (hash.startsWith("#")) return normalizeRoute(hash.slice(1));
    return normalizeRoute(location.pathname ?? "");
  }

  private hydrate(): void {
    if (this.hydrated) return;
    this.hydrated = true;
    const storage = this.storage();
    if (!storage) return;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedNavigationState>;
      if (Array.isArray(parsed.expanded))
        for (const uid of parsed.expanded)
          if (typeof uid === "string") this.expanded.add(uid);
      if (Array.isArray(parsed.collapsed))
        for (const uid of parsed.collapsed)
          if (typeof uid === "string") this.collapsed.add(uid);
      if (typeof parsed.scrollTop === "number" && parsed.scrollTop >= 0)
        this.scrollTopValue = parsed.scrollTop;
    } catch {
      // Corrupt or unavailable storage must never break navigation.
    }
  }

  private schedulePersist(): void {
    if (typeof setTimeout !== "function") return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      this.persist();
    }, SAVE_DELAY);
  }

  private persist(): void {
    const storage = this.storage();
    if (!storage) return;
    const state: PersistedNavigationState = {
      expanded: [...this.expanded],
      collapsed: [...this.collapsed],
      scrollTop: this.scrollTopValue,
    };
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage quota or privacy restrictions are non-fatal.
    }
  }

  private storage(): Storage | undefined {
    try {
      return (globalThis as { sessionStorage?: Storage }).sessionStorage;
    } catch {
      return undefined;
    }
  }
}

let sharedNavigationState: DocsNavigationStateService | undefined;

/**
 * @description Returns the process-wide shared navigation state store.
 * @summary Lazily creates one {@link DocsNavigationStateService} so the recursive
 * nav tree and the sidebar wrapper observe the same disclosure and scroll state
 * within a document.
 * @returns {DocsNavigationStateService} the shared navigation state instance.
 * @function docsNavigationState
 * @memberOf module:docaf
 */
export function docsNavigationState(): DocsNavigationStateService {
  return (sharedNavigationState ??= new DocsNavigationStateService());
}

function normalizeRoute(route: string): string {
  let value = String(route ?? "").trim();
  const hashIndex = value.indexOf("#");
  if (hashIndex >= 0) value = value.slice(0, hashIndex);
  const queryIndex = value.indexOf("?");
  if (queryIndex >= 0) value = value.slice(0, queryIndex);
  try {
    value = decodeURI(value);
  } catch {
    // Keep undecodable routes verbatim.
  }
  return value.replace(/^\/+/, "").replace(/\/+$/, "");
}
