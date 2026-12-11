import { Component, Input } from "@angular/core";
import { RouterLink } from "@angular/router";
import { DocsChildrenComponent } from "../docs-children/docs-children.component";
import { asMembers } from "../docs-shared";
import { groupMembers } from "../docs-shared";
import { DocsBlockBase } from "../docs-block-base";
import { routerRoute } from "../docs-shared";
import { DocsSlot } from "../../plugins/docs-slot.directive";

/**
 * @description Renders the API members of a documented symbol grouped by kind.
 * @summary Native target of the "docs.members" element: normalizes the member
 * rows, groups them by kind (methods, properties, events, ...) with friendly
 * labels, and renders each group with its members; member links fall back to
 * in-page anchors. Groups larger than `previewLimit` render a "show all"
 * control that expands the full member list.
 * @component DocsMembersComponent
 * @story ./docs-members.stories.ts
 * @story-export Default
 * @example
 * <docs-members [items]="classMembers"></docs-members>
 * @category Components
 */
@Component({
  selector: "docs-members",
  standalone: true,
  imports: [
    DocsSlot,
    RouterLink, 
    DocsChildrenComponent
  ],
  templateUrl: "./docs-members.component.html",
  styleUrl: "./docs-members.component.css",
})
export class DocsMembersComponent extends DocsBlockBase {

  /** @description Max members shown per group before the expand control; unset shows all. */
  @Input() previewLimit?: number;
  /** @description Authoritative total member count, overriding the visible-list length. */
  @Input() totalCount?: number;

  private expanded = new Set<string>();

  /**
   * @description Normalizes a member's stored route for safe RouterLink binding.
   * @param {string} [route] - stored documentation route.
   * @returns {string | undefined} the route safe to pass to RouterLink.
   */
  linkRoute(route?: string): string | undefined {
    return routerRoute(route);
  }

  /** @description The normalized member rows supplied by the page model. */
  get members() {
    return asMembers(this.listValue);
  }

  /** @description The member rows grouped by kind with friendly labels. */
  get groups() {
    return groupMembers(this.members);
  }

  /**
   * @description The members of a group to render, respecting the preview limit
   * and the group's expanded state.
   * @param {{ kind: string; members: unknown[] }} group - the member group.
   * @returns {unknown[]} the visible member rows.
   */
  visibleMembers(group: { kind: string; members: unknown[] }): unknown[] {
    const limit = this.previewLimit;
    if (!limit || limit <= 0 || this.expanded.has(group.kind)) return group.members;
    return group.members.slice(0, limit);
  }

  /**
   * @description Whether a group has been explicitly expanded.
   * @param {string} kind - the group kind.
   * @returns {boolean} `true` when the group is expanded.
   */
  isExpanded(kind: string): boolean {
    return this.expanded.has(kind);
  }

  /**
   * @description Toggles a group between its preview and full member list.
   * @param {string} kind - the group kind.
   */
  toggleGroup(kind: string): void {
    if (this.expanded.has(kind)) this.expanded.delete(kind);
    else this.expanded.add(kind);
  }

  /**
   * @description The count label for a group, preferring the authoritative total.
   * @param {{ members: unknown[] }} group - the member group.
   * @returns {number} the member count to display.
   */
  groupCount(group: { members: unknown[] }): number {
    return this.totalCount ?? group.members.length;
  }

}
