import { Component, Input } from "@angular/core";
import { RouterLink } from "@angular/router";
import { docsNavigationState } from "../../runtime/DocsNavigationStateService";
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

  private get navState() {
    return docsNavigationState();
  }

  /**
   * @description Normalizes an entry's stored route for safe RouterLink binding.
   * @param {{ route?: string }} item - the navigation entry.
   * @returns {string | undefined} the route safe to pass to RouterLink.
   */
  routeOf(item: { route?: string }): string | undefined {
    return routerRoute(item.route);
  }

  /**
   * @description Whether an entry points at the page currently being viewed.
   * @param {{ route?: string }} item - the navigation entry.
   * @returns {boolean} `true` for the active page, used for styling and
   * `aria-current`.
   */
  isActive(item: { route?: string }): boolean {
    return this.navState.isActive(item.route);
  }

  /**
   * @description Whether a group is expanded, honoring explicit open/closed
   * state, auto-opening the ancestors of the active page, and defaulting small
   * groups to expanded.
   * @param {{ uid: string; children?: unknown[] }} item - the navigation entry.
   * @returns {boolean} `true` when the group's children are visible.
   */
  isExpanded(item: { uid: string; children?: unknown[] }): boolean {
    if (!item.children?.length) return false;
    if (this.navState.isExpanded(item.uid)) return true;
    if (this.navState.isCollapsed(item.uid)) return false;
    if (this.containsActive(item)) return true;
    return item.children.length <= 3;
  }

  /**
   * @description Opens or closes a group, recording explicit state in the shared
   * navigation store so the choice persists across page changes.
   * @param {{ uid: string; children?: unknown[] }} item - the navigation entry.
   */
  toggle(item: { uid: string; children?: unknown[] }): void {
    this.navState.setExpanded(item.uid, !this.isExpanded(item));
  }

  private containsActive(item: { children?: unknown[] }): boolean {
    for (const child of (item.children ?? []) as {
      route?: string;
      children?: unknown[];
    }[]) {
      if (this.navState.isActive(child.route)) return true;
      if (child.children?.length && this.containsActive(child)) return true;
    }
    return false;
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
