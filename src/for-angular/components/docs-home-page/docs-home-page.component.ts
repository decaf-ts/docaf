import { Component } from "@angular/core";
import { RouterLink } from "@angular/router";
import { ComponentRendererComponent } from "@decaf-ts/for-angular";
import { DocsPageBase } from "../docs-page-base";
import { DocsSlot } from "../../plugins/docs-slot.directive";
import { asFields, fieldValue, routerRoute } from "../docs-shared";
import type { DocsSectionEntry } from "../../../ui/views/DocsViews";

/**
 * @description Renders the documentation home page from its layout blocks.
 * @summary Native target of the "docs.layout.home" element: composes the page
 * hero (site title, tagline, and install command), the primary call to action,
 * and the auto-generated "explore" cards from the layout's child section
 * blocks, including their entry counts and preview limits.
 * @component DocsHomePageComponent
 * @story ./docs-home-page.stories.ts
 * @story-export Default
 * @example
 * <docs-home-page [value]="homeLayout"></docs-home-page>
 * @category Components
 */
@Component({
  selector: "docs-home-page",
  standalone: true,
  imports: [
    DocsSlot,
    RouterLink,
    ComponentRendererComponent
  ],
  templateUrl: "./docs-home-page.component.html",
  styleUrl: "./docs-home-page.component.css",
})
export class DocsHomePageComponent extends DocsPageBase {

  /** @description Documented site title from the build config, defaulting to "Documentation". */
  get siteTitle(): string {
    const config = (globalThis as { __DOCAF_DOCS_CONFIG__?: { title?: string } })
      .__DOCAF_DOCS_CONFIG__;
    return (config?.title ?? "").trim() || "Documentation";
  }

  /** @description Static marketing tagline shown under the site title. */
  get tagline(): string {
    return "Generated, type-aware documentation for your TypeScript API, components, tutorials and diagrams.";
  }

  /** @description Install command for the documented package, or a plain `npm install` fallback. */
  get installCommand(): string {
    const title = this.siteTitle;
    return /^@[^/]+\//.test(title) || /^[a-z0-9][a-z0-9._-]*$/i.test(title)
      ? `npm install ${title}`
      : "npm install";
  }

  /** @description Explore sections read from the home layout's child fields. */
  get sections(): DocsSectionEntry[] {
    const direct = fieldValue(this.sectionsBlock);
    if (Array.isArray(direct)) return direct as DocsSectionEntry[];
    for (const child of asFields(this.sectionsBlock?.children)) {
      const value = fieldValue(child);
      if (Array.isArray(value)) return value as DocsSectionEntry[];
    }
    return [];
  }

  /**
   * @description Up to six explore cards, each with a label, entry count, and
   * kind-specific hint, derived from the home sections.
   * @returns {{ key: string; label: string; count: number; hint: string }[]} the cards.
   */
  get cards(): { key: string; label: string; count: number; hint: string }[] {
    const hints: Record<string, string> = {
      tutorial: "Guides and walkthroughs",
      component: "UI building blocks",
      class: "Classes and models",
      interface: "Type contracts",
      function: "Utilities and helpers",
      module: "Package modules",
      namespace: "Grouped exports",
      typedef: "Type aliases",
    };
    return this.sections.slice(0, 6).map((section) => ({
      key: section.key,
      label: section.title ?? section.key,
      count: section.count ?? section.members?.length ?? 0,
      hint: hints[section.key] ?? "Browse the reference",
    }));
  }

  /** @description Route of the first explore member, used by the hero call to action. */
  get primaryRoute(): string {
    for (const section of this.sections) {
      const member = section.members?.find((entry) => Boolean(entry.route));
      if (member?.route) return member.route;
    }
    return "/";
  }

  /**
   * @description Builds the in-page anchor for an explore section.
   * @param {string} key - the section key.
   * @returns {string} the anchor id.
   */
  anchor(key: string): string {
    return `section-${key}`;
  }

  /**
   * @description Normalizes a stored route for safe RouterLink binding.
   * @param {string} [route] - stored documentation route.
   * @returns {string | undefined} the route safe to pass to RouterLink.
   */
  linkRoute(route?: string): string | undefined {
    return routerRoute(route);
  }

}
