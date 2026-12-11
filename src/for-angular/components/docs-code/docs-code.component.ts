import { Component, Input } from "@angular/core";
import { highlightCode } from "../docs-shared";
import { DocsBlockBase } from "../docs-block-base";

/**
 * @description Renders a syntax-highlighted code block with a copy-to-clipboard button.
 * @summary Native target of the "docs.code" element. Highlights the resolved
 * code (explicit `code` input, a "docs.code" child, or the block value) with
 * the shared lightweight highlighter, labels the language, and copies the raw
 * code to the clipboard on demand.
 * @component DocsCodeComponent
 * @story ./docs-code.stories.ts
 * @story-export Default
 * @example
 * <docs-code [code]="'const x = 1;'" [language]="'ts'"></docs-code>
 * @category Components
 */
@Component({
  selector: "docs-code",
  standalone: true,
  imports: [
    
  ],
  templateUrl: "./docs-code.component.html",
  styleUrl: "./docs-code.component.css",
})
export class DocsCodeComponent extends DocsBlockBase {

  /** @description Whether the last copy attempt succeeded (shown briefly). */
  copied = false;
  /** @description Whether the last copy attempt failed (shown briefly). */
  copyError = false;

  /** @description Render a line-number gutter (used by source views). */
  @Input() lineNumbers = false;

  get highlighted(): string {
    return highlightCode(this.codeValue, this.languageValue);
  }

  get lineNumberText(): string {
    const total = this.codeValue.split("\n").length;
    return Array.from({ length: total }, (_, index) => String(index + 1)).join("\n");
  }

  get languageLabel(): string {
    return (this.languageValue ?? "ts").toLowerCase();
  }

  /**
   * @description Copies the code block to the clipboard, flagging success or
   * failure when the clipboard is unavailable or the write is rejected.
   * @returns {Promise<void>} resolves when the attempt completes.
   */
  async copy(): Promise<void> {
    this.copyError = false;
    try {
      if (typeof navigator === "undefined" || !navigator.clipboard)
        throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(this.codeValue);
      this.copied = true;
      setTimeout(() => {
        this.copied = false;
      }, 1500);
    } catch {
      this.copyError = true;
      setTimeout(() => {
        this.copyError = false;
      }, 2500);
    }
  }

}
