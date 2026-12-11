import {
  Component,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
} from "@angular/core";
import { Router, RouterLink } from "@angular/router";
import { DocsBlockBase } from "../docs-block-base";
import { routerRoute } from "../docs-shared";

/**
 * @description Minimal search-index record shared by the inline search box and
 * the command palette.
 * @summary Carries the identity, display name, kind, optional summary, and
 * navigation target of a single searchable documentation entry.
 * @interface DocsSearchItem
 * @category Components
 */
interface DocsSearchItem {
  uid: string;
  name: string;
  kind: string;
  summary?: string;
  route?: string;
  anchor?: string;
}

/**
 * @description A group of search results of the same kind.
 * @summary Holds the raw kind key, its human-readable label, and the matching
 * entries; used by the command palette to render type-grouped result sections.
 * @interface DocsSearchGroup
 * @category Components
 */
interface DocsSearchGroup {
  kind: string;
  label: string;
  items: DocsSearchItem[];
}

/**
 * @description Display labels for each searchable documentation kind.
 * @summary Falls back to a naive pluralization when a kind is not listed.
 * @constant
 * @category Components
 */
const KIND_LABELS: Record<string, string> = {
  tutorial: "Tutorials",
  component: "Components",
  class: "Classes",
  interface: "Interfaces",
  function: "Functions",
  module: "Modules",
  namespace: "Namespaces",
  typedef: "Types",
  enum: "Enums",
  mixin: "Mixins",
  external: "Externals",
};

/**
 * @description Published search index shared between the inline search box and
 * the command palette.
 * @summary Populated by {@link DocsSearchComponent} when it initializes, so the
 * palette can query the same entries without reading the page model again.
 * @category Components
 */
let searchIndex: DocsSearchItem[] = [];

/**
 * @description Escapes HTML-significant characters in a value before it is
 * interpolated into the highlighted search markup.
 * @param {string} value - raw text to escape.
 * @returns {string} the escaped text, safe for `innerHTML`-style rendering.
 * @category Components
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * @description Opens the global documentation search palette.
 * @summary Dispatches the `docs-search-open` browser event that the palette and
 * the site header listen for; a no-op outside the browser.
 * @category Components
 */
function openSearch(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("docs-search-open"));
}

/**
 * @description Renders the client-side documentation search box with live results.
 * @summary Native target of the "docs.search" element. Filters the provided
 * search index entries (from the `items`/`value` input) against the typed term,
 * matching entry names and summaries case-insensitively, and renders at most
 * 20 matching entries as links. The input is keyboard reachable with `/`, Escape
 * clears the current term, and the result list announces changes politely.
 * @component DocsSearchComponent
 * @story ./docs-search.stories.ts
 * @story-export Default
 * @example
 * <docs-search [items]="searchEntries"></docs-search>
 * @category Components
 */
@Component({
  selector: "docs-search",
  standalone: true,
  imports: [
    RouterLink
  ],
  templateUrl: "./docs-search.component.html",
  styleUrl: "./docs-search.component.css",
})
export class DocsSearchComponent extends DocsBlockBase implements OnInit {

  @ViewChild("searchInput")
  searchInput?: ElementRef<HTMLInputElement>;

  /** @description Current search term typed into the inline search box. */
  term = "";

  /** @description All valid search-index entries supplied by the page model. */
  get entries(): DocsSearchItem[] {
    return (this.listValue as DocsSearchItem[]).filter(
      (entry) => Boolean(entry) && typeof entry === "object"
    );
  }

  /**
   * @description Up to 20 entries whose name or summary matches the current term.
   * @returns {DocsSearchItem[]} the ranked, case-insensitive matches.
   */
  get results(): DocsSearchItem[] {
    const term = this.term.trim().toLowerCase();
    if (!term) return [];
    return this.entries
      .filter(
        (entry) =>
          entry.name?.toLowerCase().includes(term) ||
          (entry.summary ?? "").toLowerCase().includes(term)
      )
      .slice(0, 20);
  }

  /**
   * @description Publishes this box's entries so the command palette can query
   * the same search index.
   */
  ngOnInit(): void {
    searchIndex = this.entries;
  }

  /**
   * @description Normalizes a stored route for safe RouterLink binding.
   * @param {string} [route] - stored documentation route.
   * @returns {string | undefined} the route safe to pass to RouterLink.
   */
  linkRoute(route?: string): string | undefined {
    return routerRoute(route);
  }

  update(value: string): void {
    this.term = value;
  }

  clear(): void {
    this.term = "";
    this.searchInput?.nativeElement.focus();
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.stopPropagation();
      this.clear();
    }
  }

  /** @description Opens the shared command palette search dialog. */
  openPalette(): void {
    openSearch();
  }

  /**
   * @description Opens the command palette when `/` is pressed outside an
   * editable control.
   * @param {KeyboardEvent} event - the document keydown event.
   */
  @HostListener("document:keydown", ["$event"])
  onDocumentKeydown(event: KeyboardEvent): void {
    if (event.key !== "/" || event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.isContentEditable ||
        /^(input|textarea|select)$/i.test(target.tagName))
    )
      return;
    event.preventDefault();
    openSearch();
  }

}

/**
 * @description Command-palette search dialog shared by the docs site.
 * @summary Full-screen search surface mounted once in the site layout. It
 * listens for the global `docs-search-open` event (dispatched by the header
 * search button and the `/` shortcut), the Cmd/Ctrl-K shortcut, and implements
 * combobox/listbox keyboard navigation over the published search index.
 * @component DocsSearchPaletteComponent
 * @category Components
 */
@Component({
  selector: "docs-search-palette",
  standalone: true,
  imports: [RouterLink],
  templateUrl: "./docs-search-palette.component.html",
  styleUrl: "./docs-search.component.css",
})
export class DocsSearchPaletteComponent {

  @ViewChild("paletteInput")
  paletteInput?: ElementRef<HTMLInputElement>;

  /** @description Whether the palette dialog is currently mounted and visible. */
  open = false;
  /** @description Current search term typed into the palette input. */
  term = "";
  /** @description Index of the keyboard-highlighted entry in `flatResults`. */
  activeIndex = 0;

  /** @description Element focused before the palette opened, restored on close. */
  private lastFocus?: HTMLElement;

  constructor(private readonly router: Router) {}

  /** @description The published search index shared by the inline search box. */
  get entries(): DocsSearchItem[] {
    return searchIndex;
  }

  /**
   * @description Up to 80 entries whose name, summary, or kind matches the
   * current term.
   * @returns {DocsSearchItem[]} the ranked, case-insensitive matches.
   */
  get results(): DocsSearchItem[] {
    const term = this.term.trim().toLowerCase();
    if (!term) return [];
    return this.entries
      .filter(
        (entry) =>
          entry.name?.toLowerCase().includes(term) ||
          (entry.summary ?? "").toLowerCase().includes(term) ||
          (entry.kind ?? "").toLowerCase().includes(term)
      )
      .slice(0, 80);
  }

  /**
   * @description Matches grouped by entry kind and sorted by display label.
   * @returns {DocsSearchGroup[]} the grouped, labelled result sections.
   */
  get groups(): DocsSearchGroup[] {
    const groups = new Map<string, DocsSearchItem[]>();
    for (const entry of this.results) {
      const key = entry.kind || "member";
      const list = groups.get(key) ?? [];
      list.push(entry);
      groups.set(key, list);
    }
    return [...groups.entries()]
      .map(([kind, items]) => ({
        kind,
        label: KIND_LABELS[kind] ?? `${kind.charAt(0).toUpperCase()}${kind.slice(1)}s`,
        items,
      }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }

  /** @description All grouped results flattened into keyboard-navigation order. */
  get flatResults(): DocsSearchItem[] {
    return this.groups.flatMap((group) => group.items);
  }

  /** @description DOM id of the currently highlighted option, for `aria-activedescendant`. */
  get activeId(): string | undefined {
    const item = this.flatResults[this.activeIndex];
    return item ? this.optionId(item) : undefined;
  }

  /**
   * @description Updates the active term and resets the highlighted entry.
   * @param {string} value - the new search term.
   */
  update(value: string): void {
    this.term = value;
    this.activeIndex = 0;
  }

  /**
   * @description Opens the palette, remembers the previously focused element,
   * locks background scroll, and focuses the palette input.
   */
  openPalette(): void {
    if (this.open) return;
    this.lastFocus =
      typeof document !== "undefined"
        ? (document.activeElement as HTMLElement | null) ?? undefined
        : undefined;
    this.open = true;
    this.term = "";
    this.activeIndex = 0;
    if (typeof document !== "undefined") document.body.style.overflow = "hidden";
    setTimeout(() => this.paletteInput?.nativeElement.focus(), 0);
  }

  /**
   * @description Closes the palette, releases scroll lock, and restores focus
   * to the element that opened it.
   */
  closePalette(): void {
    if (!this.open) return;
    this.open = false;
    if (typeof document !== "undefined") document.body.style.overflow = "";
    this.lastFocus?.focus();
  }

  /**
   * @description Closes the palette when the backdrop itself, not its content,
   * is clicked.
   * @param {MouseEvent} event - the backdrop click event.
   */
  onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.closePalette();
  }

  /**
   * @description Handles combobox/listbox keyboard navigation: Escape closes,
   * arrows/Home/End move the highlight, and Enter selects the active entry.
   * @param {KeyboardEvent} event - the palette keydown event.
   */
  onKeydown(event: KeyboardEvent): void {
    const total = this.flatResults.length;
    if (event.key === "Escape") {
      event.preventDefault();
      this.closePalette();
      return;
    }
    if (event.key === "Tab") {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      this.activeIndex = total ? (this.activeIndex + 1) % total : 0;
      this.scrollActiveIntoView();
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      this.activeIndex = total ? (this.activeIndex - 1 + total) % total : 0;
      this.scrollActiveIntoView();
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      this.activeIndex = 0;
      this.scrollActiveIntoView();
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      this.activeIndex = Math.max(0, total - 1);
      this.scrollActiveIntoView();
      return;
    }
    if (event.key === "Enter") {
      const item = this.flatResults[this.activeIndex];
      if (item) {
        event.preventDefault();
        this.select(item);
      }
    }
  }

  /**
   * @description Closes the palette and navigates to the selected entry,
   * appending its anchor when present.
   * @param {DocsSearchItem} item - the selected search entry.
   */
  select(item: DocsSearchItem): void {
    this.closePalette();
    if (!item.route) return;
    const url = item.anchor ? `${item.route}#${item.anchor}` : item.route;
    void this.router.navigateByUrl(url);
  }

  /**
   * @description Normalizes a stored route for safe RouterLink binding.
   * @param {string} [route] - stored documentation route.
   * @returns {string | undefined} the route safe to pass to RouterLink.
   */
  linkRoute(route?: string): string | undefined {
    return routerRoute(route);
  }

  /**
   * @description Builds the stable DOM id used for a result option.
   * @param {DocsSearchItem} item - the search entry.
   * @returns {string} the option id, with non-id characters sanitized.
   */
  optionId(item: DocsSearchItem): string {
    return `docs-search-option-${item.uid.replace(/[^a-z0-9_-]+/gi, "-")}`;
  }

  /**
   * @description Escapes a result string and wraps the matching term in
   * `<mark>` tags for highlighting.
   * @param {string} [value] - the raw string to highlight.
   * @returns {string} safe HTML markup with the match highlighted.
   */
  highlight(value: string | undefined): string {
    const text = value ?? "";
    const term = this.term.trim();
    if (!term) return escapeHtml(text);
    const safe = escapeHtml(text);
    const pattern = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return safe.replace(new RegExp(`(${pattern})`, "gi"), "<mark>$1</mark>");
  }

  /**
   * @description `trackBy` key for a result group.
   * @param {number} _index - render index (unused).
   * @param {DocsSearchGroup} group - the rendered group.
   * @returns {string} the group's kind, used as its identity.
   */
  trackGroup(_index: number, group: DocsSearchGroup): string {
    return group.kind;
  }

  /** @description Opens the palette when the global `docs-search-open` event fires. */
  @HostListener("window:docs-search-open")
  onOpenRequest(): void {
    this.openPalette();
  }

  /**
   * @description Opens the palette on Cmd/Ctrl-K or `/` pressed outside an
   * editable control.
   * @param {KeyboardEvent} event - the document keydown event.
   */
  @HostListener("document:keydown", ["$event"])
  onDocumentKeydown(event: KeyboardEvent): void {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      this.openPalette();
      return;
    }
    if (event.key !== "/" || event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.isContentEditable ||
        /^(input|textarea|select)$/i.test(target.tagName))
    )
      return;
    if (this.open) return;
    event.preventDefault();
    this.openPalette();
  }

  private scrollActiveIntoView(): void {
    if (typeof document === "undefined") return;
    const id = this.activeId;
    if (!id) return;
    document.getElementById(id)?.scrollIntoView({ block: "nearest" });
  }

}
