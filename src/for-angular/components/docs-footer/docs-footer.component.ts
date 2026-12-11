import { Component } from "@angular/core";
import { ComponentRendererComponent } from "@decaf-ts/for-angular";
import { DocsBlockBase } from "../docs-block-base";
import { DocsSlot } from "../../plugins/docs-slot.directive";

/**
 * @description Build-time footer configuration exposed on
 * `globalThis.__DOCAF_DOCS_CONFIG__`.
 * @summary Carries the optional slogan, repository URL, project version, build
 * id, and source revision that the footer renders.
 * @interface DocsFooterConfig
 * @category Components
 */
interface DocsFooterConfig {
  slogan?: string | null;
  repositoryUrl?: string | null;
  version?: string | null;
  buildId?: string | null;
  sourceRevision?: string | null;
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

  /** @description The reader's last page feedback choice, if any. */
  feedback?: "yes" | "no";

  /** @description Build-selected slogan, trimmed, when configured. */
  get slogan(): string | undefined {
    const config = this.config;
    const value = config?.slogan;
    return typeof value === "string" && value.trim().length
      ? value.trim()
      : undefined;
  }

  /** @description Documented project version from the build config, when set. */
  get version(): string | undefined {
    const value = this.config?.version;
    return typeof value === "string" && value.trim().length ? value.trim() : undefined;
  }

  /** @description Build identifier of the generated documentation, when set. */
  get buildId(): string | undefined {
    const value = this.config?.buildId;
    return typeof value === "string" && value.trim().length ? value.trim() : undefined;
  }

  /** @description Source revision the documentation was generated from, when set. */
  get sourceRevision(): string | undefined {
    const value = this.config?.sourceRevision;
    return typeof value === "string" && value.trim().length ? value.trim() : undefined;
  }

  /**
   * @description Repository-related footer links derived from the configured
   * repository URL; empty when no repository is configured.
   * @returns {{ label: string; url: string }[]} the repository link set.
   */
  get links(): { label: string; url: string }[] {
    const repo = this.repositoryUrl;
    if (!repo) return [];
    return [
      { label: "Repository", url: repo },
      { label: "Issues", url: `${repo}/issues` },
      { label: "Releases", url: `${repo}/releases` },
      { label: "License", url: `${repo}/blob/master/LICENSE.md` },
    ];
  }

  /** @description Prompt shown before feedback, or a thank-you after it is given. */
  get feedbackQuestion(): string {
    return this.feedback
      ? "Thanks for the feedback."
      : "Was this page helpful?";
  }

  /**
   * @description Records the reader's page feedback and best-effort persists it
   * per page in local storage.
   * @param {"yes" | "no"} value - the feedback choice.
   */
  giveFeedback(value: "yes" | "no"): void {
    this.feedback = value;
    try {
      const key = `docs-feedback:${globalThis.location?.hash ?? ""}`;
      globalThis.localStorage?.setItem(key, value);
    } catch {
      // Feedback is best-effort; the page still works without storage.
    }
  }

  private get repositoryUrl(): string | undefined {
    const value = this.config?.repositoryUrl;
    if (typeof value !== "string" || !value.trim().length) return undefined;
    return value.trim().replace(/\/$/, "");
  }

  private get config(): DocsFooterConfig | undefined {
    const value = (globalThis as { __DOCAF_DOCS_CONFIG__?: DocsFooterConfig })
      .__DOCAF_DOCS_CONFIG__;
    return value && typeof value === "object" ? value : undefined;
  }

}
