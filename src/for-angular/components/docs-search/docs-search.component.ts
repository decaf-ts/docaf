import {
  Component,
  ElementRef,
  HostListener,
  ViewChild,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import { DocsBlockBase } from "../docs-block-base";

/**
 * @description Renders the client-side documentation search box with live results.
 * @summary Native target of the "docs.search" element. Filters the provided
 * search index entries (from the `items`/`value` input) against the typed term,
 * matching entry names and summaries case-insensitively, and renders at most
 * 20 matching entries as links. The input is keyboard reachable with `/`, Escape
 * clears the current term, and the result list announces changes politely.
 * @mermaid
 * flowchart TD
 *   A[User types a term] --> B[update term]
 *   C[Press /] --> D[Focus search input]
 *   B --> E{Term empty?}
 *   E -- yes --> F[results = empty]
 *   E -- no --> G[Match name and summary case-insensitively]
 *   G --> H[Take first 20 matches]
 *   H --> I[Render result links]
 *   F --> I
 *   J[Press Escape] --> K[Clear term and refocus input]
 *   K --> F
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
export class DocsSearchComponent extends DocsBlockBase {

  @ViewChild("searchInput")
  searchInput?: ElementRef<HTMLInputElement>;

  term = "";

  get entries(): {
    uid: string;
    name: string;
    kind: string;
    summary?: string;
    route?: string;
    anchor?: string;
  }[] {
    return (this.listValue as {
      uid: string;
      name: string;
      kind: string;
      summary?: string;
      route?: string;
      anchor?: string;
    }[]).filter((entry) => Boolean(entry) && typeof entry === "object");
  }

  get results() {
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
    const input = this.searchInput?.nativeElement;
    if (!input) return;
    event.preventDefault();
    input.focus();
  }

}
