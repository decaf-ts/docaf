import { Component, HostListener } from "@angular/core";
import { ComponentRendererComponent } from "@decaf-ts/for-angular";
import { DocsElements } from "../../../ui/rendering/DocsSemanticTags";
import { DocsBlockBase } from "../docs-block-base";
import { DocsSlot } from "../../plugins/docs-slot.directive";

/**
 * @description Renders the three-column body layout of a documentation page.
 * @summary Native target of the "docs.layout.body" element: renders the
 * sidebar, the table of contents, and the page content layout (the first
 * "docs.layout.*" child that is not the site/body layout itself) side by side.
 * Below 1000px the sidebar becomes a keyboard-operable off-canvas drawer with a
 * toggle button, a dismissible scrim, and Escape-to-close; the TOC collapses to
 * an inline list below the content.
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

  toggleSidebar(): void {
    this.sidebarOpen = !this.sidebarOpen;
  }

  closeSidebar(): void {
    this.sidebarOpen = false;
  }

  @HostListener("document:keydown.escape")
  onEscape(): void {
    this.closeSidebar();
  }
}
