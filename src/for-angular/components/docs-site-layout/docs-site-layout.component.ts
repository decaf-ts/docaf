import { Component } from "@angular/core";
import { ComponentRendererComponent } from "@decaf-ts/for-angular";
import { DocsElements } from "../../../ui/rendering/DocsSemanticTags";
import { DocsBlockBase } from "../docs-block-base";
import { DocsSlot } from "../../plugins/docs-slot.directive";
import { DocsMermaidDirective } from "../docs-mermaid/docs-mermaid.directive";
import { DocsSearchPaletteComponent } from "../docs-search/docs-search.component";

/**
 * @description Renders the root site layout of a documentation page.
 * @summary Native target of the "docs.layout.site" element: resolves the
 * header, body, and footer child blocks and renders them in the site grid,
 * projecting the body layout between them. Also mounts the shared search palette
 * and provides the skip-to-content link target.
 * @component DocsSiteLayoutComponent
 * @story ./docs-site-layout.stories.ts
 * @story-export Default
 * @example
 * <docs-site-layout [value]="siteLayout"></docs-site-layout>
 * @category Components
 */
@Component({
  selector: "docs-site-layout",
  standalone: true,
  imports: [
    ComponentRendererComponent,
    DocsMermaidDirective,
    DocsSearchPaletteComponent,
    DocsSlot,
  ],
  templateUrl: "./docs-site-layout.component.html",
  styleUrl: "./docs-site-layout.component.css",
})
export class DocsSiteLayoutComponent extends DocsBlockBase {

  get headerBlock() {
    return this.child(DocsElements.HEADER);
  }

  get bodyBlock() {
    return this.child(DocsElements.BODY_LAYOUT);
  }

  get footerBlock() {
    return this.child(DocsElements.FOOTER);
  }

  /**
   * @description Moves focus to the main content region for the skip link.
   * @param {Event} event - the skip-link click event.
   */
  skipToContent(event: Event): void {
    event.preventDefault();
    if (typeof document === "undefined") return;
    const main = document.getElementById("docs-main-content");
    if (!main) return;
    main.setAttribute("tabindex", "-1");
    main.focus({ preventScroll: true });
    main.scrollIntoView({ block: "start" });
  }

}
