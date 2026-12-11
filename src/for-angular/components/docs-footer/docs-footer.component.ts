import { Component } from "@angular/core";
import { ComponentRendererComponent } from "@decaf-ts/for-angular";
import { DocsBlockBase } from "../docs-block-base";
import { DocsSlot } from "../../plugins/docs-slot.directive";

interface DocsFooterConfig {
  slogan?: string | null;
}

/**
 * @description Renders the site-wide documentation footer.
 * @summary Native target of the "docs.footer" element: displays the footer text
 * (typically project name and version), projects any extra child fields, and
 * appends the build-selected slogan from `__DOCAF_DOCS_CONFIG__`. The slogan is
 * chosen at build time from the documented repository's
 * `workdocs/assets/slogans.json`, falling back to the installed decaf packages.
 * @component DocsFooterComponent
 * @story ./docs-footer.stories.ts
 * @story-export Default
 * @example
 * <docs-footer [value]="'docaf - 1.0.0'"></docs-footer>
 * @category Components
 */
@Component({
  selector: "docs-footer",
  standalone: true,
  imports: [
    DocsSlot,
    ComponentRendererComponent
  ],
  templateUrl: "./docs-footer.component.html",
  styleUrl: "./docs-footer.component.css",
})
export class DocsFooterComponent extends DocsBlockBase {

  get slogan(): string | undefined {
    const config = (globalThis as { __DOCAF_DOCS_CONFIG__?: DocsFooterConfig })
      .__DOCAF_DOCS_CONFIG__;
    const value = config?.slogan;
    return typeof value === "string" && value.trim().length
      ? value.trim()
      : undefined;
  }

}
