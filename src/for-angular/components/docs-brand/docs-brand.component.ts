import { Component } from "@angular/core";
import { RouterLink } from "@angular/router";
import { DocsBlockBase } from "../docs-block-base";

interface DocsBrandConfig {
  logo?: string | null;
  title?: string | null;
}

/**
 * @description Renders the documentation site brand as a link back to the home route.
 * @summary Native target of the "docs.brand" element: shows the brand text and
 * links to the route declared by the `route` child field (defaulting to "/").
 * When the build embeds `globalThis.__DOCAF_DOCS_CONFIG__`, the configured
 * title overrides the manifest name and a configured logo is rendered as an
 * image instead of the generated brand mark.
 * @component DocsBrandComponent
 * @story ./docs-brand.stories.ts
 * @story-export Default
 * @example
 * <docs-brand [value]="'docaf'"></docs-brand>
 * @category Components
 */
@Component({
  selector: "docs-brand",
  standalone: true,
  imports: [
    RouterLink
  ],
  templateUrl: "./docs-brand.component.html",
  styleUrl: "./docs-brand.component.css",
})
export class DocsBrandComponent extends DocsBlockBase {

  get route(): string {
    const props = (this.named("route")?.props ?? {}) as Record<string, unknown>;
    return (props["route"] as string) ?? "/";
  }

  get logo(): string | undefined {
    const logo = this.config?.logo;
    return typeof logo === "string" && logo.trim().length ? logo.trim() : undefined;
  }

  get brandName(): string {
    const title = this.config?.title;
    if (typeof title === "string" && title.trim().length) return title.trim();
    return this.textValue;
  }

  private get config(): DocsBrandConfig | undefined {
    const value = (globalThis as { __DOCAF_DOCS_CONFIG__?: DocsBrandConfig })
      .__DOCAF_DOCS_CONFIG__;
    return value && typeof value === "object" ? value : undefined;
  }

}
