import { Component, ElementRef, HostListener, ViewChild } from "@angular/core";
import { ComponentRendererComponent } from "@decaf-ts/for-angular";
import { DocsElements } from "../../../ui/rendering/DocsSemanticTags";
import { DocsBlockBase } from "../docs-block-base";
import { DocsSlot } from "../../plugins/docs-slot.directive";

/**
 * @description Renders the three-column body layout of a documentation page.
 * @summary Native target of the "docs.layout.body" element: renders the
 * sidebar, the table of contents, and the page content layout (the first
 * "docs.layout.*" child that is not the site/body layout itself) side by side.
 * Below 1000px the sidebar becomes a modal navigation dialog with a toggle
 * button, a dismissible scrim, focus trap, scroll lock, and Escape-to-close;
 * the TOC collapses to an inline list below the content.
 * @component DocsBodyLayoutComponent
 * @story ./docs-body-layout.stories.ts
 * @story-export Default
 * @example
 * <docs-body-layout [value]="bodyLayout"></docs-body-layout>
 * @category Components
 */
@Component({
  selector: "docs-body-layout",
  standalone: true,
  imports: [
    ComponentRendererComponent,
    DocsSlot,
  ],
  templateUrl: "./docs-body-layout.component.html",
  styleUrl: "./docs-body-layout.component.css",
})
export class DocsBodyLayoutComponent extends DocsBlockBase {

  /** @description The off-canvas sidebar panel element, used for focus trapping. */
  @ViewChild("sidebarPanel") sidebarPanel?: ElementRef<HTMLElement>;
  /** @description The sidebar toggle button, refocused when the drawer closes. */
  @ViewChild("sidebarToggle") sidebarToggle?: ElementRef<HTMLButtonElement>;

  /** @description Whether the mobile sidebar drawer is open. */
  sidebarOpen = false;

  get sidebarBlock() {
    return this.child(DocsElements.SIDEBAR);
  }

  get tocBlock() {
    return this.child(DocsElements.TOC);
  }

  get contentBlock() {
    const excluded = new Set<string>([
      DocsElements.SITE_LAYOUT,
      DocsElements.BODY_LAYOUT,
      DocsElements.SIDEBAR,
      DocsElements.TOC,
    ]);
    return this.blocks.find(
      (block) => block.tag.startsWith("docs.layout.") && !excluded.has(block.tag)
    );
  }

  /** @description Opens or closes the sidebar drawer, locking scroll and moving focus when open. */
  toggleSidebar(): void {
    this.sidebarOpen = !this.sidebarOpen;
    if (this.sidebarOpen) {
      if (typeof document !== "undefined") document.body.style.overflow = "hidden";
      setTimeout(() => this.focusFirst(), 0);
    } else {
      this.unlock();
    }
  }

  /** @description Closes the sidebar drawer, unlocks scroll, and restores toggle focus. */
  closeSidebar(): void {
    if (!this.sidebarOpen) return;
    this.sidebarOpen = false;
    this.unlock();
    this.sidebarToggle?.nativeElement.focus();
  }

  /**
   * @description Closes the drawer after an in-panel navigation link is clicked.
   * @param {MouseEvent} event - the panel click event.
   */
  onPanelClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest("a")) this.closeSidebar();
  }

  /**
   * @description Traps Tab focus within the open sidebar panel.
   * @param {KeyboardEvent} event - the panel keydown event.
   */
  onPanelKeydown(event: KeyboardEvent): void {
    if (!this.sidebarOpen || event.key !== "Tab") return;
    const panel = this.sidebarPanel?.nativeElement;
    if (!panel) return;
    const focusable = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((element) => element.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  @HostListener("document:keydown.escape")
  onEscape(): void {
    this.closeSidebar();
  }

  private focusFirst(): void {
    const panel = this.sidebarPanel?.nativeElement;
    if (!panel) return;
    // Prefer the current page's navigation link: focusing the first focusable
    // (the search box) would scroll the drawer back to the top and hide the
    // active item on deep links.
    const target =
      panel.querySelector<HTMLElement>('a[aria-current="page"]') ??
      panel.querySelector<HTMLElement>("input, button, a[href]");
    target?.focus();
  }

  private unlock(): void {
    if (typeof document !== "undefined") document.body.style.overflow = "";
  }
}
