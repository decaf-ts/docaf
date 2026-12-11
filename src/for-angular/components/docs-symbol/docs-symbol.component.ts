import { Component } from "@angular/core";
import { ComponentRendererComponent } from "@decaf-ts/for-angular";
import { renderMarkdown } from "../docs-shared";
import { DocsBlockBase } from "../docs-block-base";
import { DocsSlot } from "../../plugins/docs-slot.directive";

/**
 * @description Renders the symbol header (name, kind, category, summary) of a docs page.
 * @summary Native target of the "docs.symbol" element: extracts the title,
 * kind, category and summary child fields, renders the summary as markdown,
 * derives an "edit this page" link from the source file and repository URL when
 * available, and projects every non-reserved child block below the header.
 * @component DocsSymbolComponent
 * @story ./docs-symbol.stories.ts
 * @story-export Default
 * @example
 * <docs-symbol [value]="{ title: 'DocletModel', kind: 'class' }"></docs-symbol>
 * @category Components
 */
@Component({
  selector: "docs-symbol",
  standalone: true,
  imports: [
    DocsSlot,
    ComponentRendererComponent
  ],
  templateUrl: "./docs-symbol.component.html",
  styleUrl: "./docs-symbol.component.css",
})
export class DocsSymbolComponent extends DocsBlockBase {

  get title(): string {
    return this.childText("title");
  }

  get kind(): string {
    return this.childText("kind");
  }

  get category(): string {
    return this.childText("category");
  }

  get summary(): string {
    return this.childText("summary");
  }

  get summaryHtml(): string {
    return renderMarkdown(this.summary);
  }

  /** @description Source file of the documented symbol, when the page provides it. */
  get sourceFile(): string {
    return this.childText("sourceFile");
  }

  /**
   * @description Repository "edit" URL for the source file, or `undefined` when
   * the page has no source file or the build has no repository URL.
   * @returns {string | undefined} the edit URL.
   */
  get editUrl(): string | undefined {
    const source = this.sourceFile;
    const config = (globalThis as { __DOCAF_DOCS_CONFIG__?: { repositoryUrl?: string } })
      .__DOCAF_DOCS_CONFIG__;
    const repo = (config?.repositoryUrl ?? "").trim().replace(/\/$/, "");
    if (!source || !repo) return undefined;
    const path = source.startsWith("src/") ? source : `src/${source}`;
    return `${repo}/edit/master/${path}`;
  }

  get extras() {
    const names = new Set(["title", "kind", "category", "summary"]);
    return this.blocks.filter((block) => !names.has(String(block.props?.["name"] ?? "")));
  }

}
