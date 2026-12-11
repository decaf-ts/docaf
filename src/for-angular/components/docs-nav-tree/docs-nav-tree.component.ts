import { Component, Input } from "@angular/core";
import { RouterLink } from "@angular/router";
import { DocsBlockBase } from "../docs-block-base";
import { routerRoute } from "../docs-shared";

/**
 * @description Renders one level (and nested levels) of the documentation navigation tree.
 * @summary Native target of the "docs.navigation" element and the recursive
 * building block of the sidebar: takes navigation entries with optional
 * `children` and renders links for each entry, recursing into child levels.
 * Groups are collapsible disclosure buttons with aria-expanded state.
 * Re-exported as `DocsNavChildrenComponent` for renderer-agnostic consumers.
 * @component DocsNavTreeComponent
 * @story ./docs-nav-tree.stories.ts
 * @story-export Default
 * @example
 * <docs-nav-tree [items]="navigationItems"></docs-nav-tree>
 * @category Components
 */
@Component({
  selector: "docs-nav-tree",
  standalone: true,
  imports: [
    RouterLink
  ],
  templateUrl: "./docs-nav-tree.component.html",
  styleUrl: "./docs-nav-tree.component.css",
})
export class DocsNavTreeComponent extends DocsBlockBase {

  /** @description Whether this is the top-level tree rather than a nested child. */
  @Input() root = true;

  private expanded = new Set<string>();
  private collapsed = new Set<string>();

  /**
   * @description Normalizes an entry's stored route for safe RouterLink binding.
   * @param {{ route?: string }} item - the navigation entry.
   * @returns {string | undefined} the route safe to pass to RouterLink.
   */
  routeOf(item: { route?: string }): string | undefined {
    return routerRoute(item.route);
  }

  /**
   * @description Whether a group is expanded, honoring explicit open/closed
   * state and defaulting small groups to expanded.
   * @param {{ uid: string; children?: unknown[] }} item - the navigation entry.
   * @returns {boolean} `true` when the group's children are visible.
   */
  isExpanded(item: { uid: string; children?: unknown[] }): boolean {
    if (!item.children?.length) return false;
    if (this.expanded.has(item.uid)) return true;
    if (this.collapsed.has(item.uid)) return false;
    return item.children.length <= 3;
  }

  /**
   * @description Opens or closes a group, recording explicit state so the
   * default rule does not override the user's choice.
   * @param {{ uid: string; children?: unknown[] }} item - the navigation entry.
   */
  toggle(item: { uid: string; children?: unknown[] }): void {
    if (this.isExpanded(item)) {
      this.expanded.delete(item.uid);
      this.collapsed.add(item.uid);
    } else {
      this.collapsed.delete(item.uid);
      this.expanded.add(item.uid);
    }
  }

  get treeItems(): {
    uid: string;
    label: string;
    route?: string;
    anchor?: string;
    kind?: string;
    children?: unknown[];
  }[] {
    return (this.items as {
      uid: string;
      label: string;
      route?: string;
      anchor?: string;
      kind?: string;
      children?: unknown[];
    }[]) ?? [];
  }

}
