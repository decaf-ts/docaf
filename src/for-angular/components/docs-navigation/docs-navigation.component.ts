import { Component } from "@angular/core";
import { DocsNavTreeComponent } from "../docs-nav-tree/docs-nav-tree.component";
import { DocsBlockBase } from "../docs-block-base";

/**
 * @description One sidebar navigation entry rendered by the navigation list.
 * @summary Carries an entry's identity, label, optional route/anchor/kind, and
 * nested children for the recursive nav tree.
 * @interface DocsNavItem
 * @category Components
 */
interface DocsNavItem {
  uid: string;
  label: string;
  route?: string;
  anchor?: string;
  kind?: string;
  children?: DocsNavItem[];
}

/**
 * @description Renders the full sidebar navigation list from flattened navigation entries.
 * @summary Native target of the "docs.navigation.items" element: maps the
 * navigation entry list (produced by DocsPageService) to the recursive
 * `docs-nav-tree`, rendering the complete sidebar menu with a client-side
 * type/text filter.
 * @component DocsNavigationItemsComponent
 * @story ./docs-navigation.stories.ts
 * @story-export Default
 * @example
 * <docs-navigation [items]="navigationEntries"></docs-navigation>
 * @category Components
 */
@Component({
  selector: "docs-navigation",
  standalone: true,
  imports: [
    DocsNavTreeComponent
  ],
  templateUrl: "./docs-navigation.component.html",
  styleUrl: "./docs-navigation.component.css",
})
export class DocsNavigationItemsComponent extends DocsBlockBase {

  /** @description Current client-side type/text filter for the navigation list. */
  filterTerm = "";

  /** @description All valid navigation entries supplied by the page model. */
  get navigationItems(): DocsNavItem[] {
    return (this.listValue as DocsNavItem[]).filter(
      (item) => Boolean(item) && typeof item === "object"
    );
  }

  /**
   * @description Navigation entries matching the current filter, keeping the
   * ancestors of any matching descendant.
   * @returns {DocsNavItem[]} the filtered, still-nested entries.
   */
  get filteredItems(): DocsNavItem[] {
    const term = this.filterTerm.trim().toLowerCase();
    if (!term) return this.navigationItems;
    return this.filterItems(this.navigationItems, term);
  }

  /**
   * @description Updates the navigation filter term.
   * @param {string} value - the new filter text.
   */
  updateFilter(value: string): void {
    this.filterTerm = value;
  }

  private filterItems(items: DocsNavItem[], term: string): DocsNavItem[] {
    const filtered: DocsNavItem[] = [];
    for (const item of items) {
      const children = item.children
        ? this.filterItems(item.children, term)
        : [];
      const matches = (item.label ?? "").toLowerCase().includes(term);
      if (matches || children.length)
        filtered.push({ ...item, children: children.length ? children : item.children });
    }
    return filtered;
  }

}
