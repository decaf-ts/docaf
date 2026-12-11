import { Component, OnInit } from "@angular/core";
import { RouterLink } from "@angular/router";
import { ComponentRendererComponent } from "@decaf-ts/for-angular";
import { DocsElements } from "../../../ui/rendering/DocsSemanticTags";
import { DocsBlockBase } from "../docs-block-base";
import { DocsSlot } from "../../plugins/docs-slot.directive";

interface DocsHeaderNavLink {
  label: string;
  url: string;
}

interface DocsBrandConfig {
  logo?: string | null;
  title?: string | null;
  navLinks?: DocsHeaderNavLink[];
}

/**
 * @description Renders the site-wide documentation header.
 * @summary Native target of the "docs.header" layout element: renders the brand
 * block, the optional version text, any extra child blocks (e.g. search or
 * navigation) projected below, plus the build-provided nav links and an
 * accessible theme picker for the shipped light, dark, solar, and high-contrast
 * themes. The picker persists the choice in localStorage and reflects it on the
 * document root so a reload keeps the selected theme.
 * @component DocsHeaderComponent
 * @story ./docs-header.stories.ts
 * @story-export Default
 * @example
 * <docs-header [value]="{ brand: 'docaf', version: '1.0.0' }"></docs-header>
 * @category Components
 */
@Component({
  selector: "docs-header",
  standalone: true,
  imports: [
    DocsSlot,
    RouterLink,
    ComponentRendererComponent
  ],
  templateUrl: "./docs-header.component.html",
  styleUrl: "./docs-header.component.css",
})
export class DocsHeaderComponent extends DocsBlockBase implements OnInit {
  /** @description The active `data-theme` value for the documentation site. */
  theme = "light";
  /** @description The themes offered by the theme picker, with display labels. */
  readonly themes: { value: string; label: string }[] = [
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
    { value: "solar", label: "Solar" },
    { value: "contrast", label: "High contrast" },
  ];

  get brandBlock() {
    return this.child(DocsElements.BRAND);
  }

  get versionText(): string {
    return this.childText("version");
  }

  get extraBlocks() {
    return this.blocks.filter(
      (block) =>
        block.tag !== DocsElements.BRAND &&
        !(block.props?.["name"] === "version")
    );
  }

  get navLinks(): DocsHeaderNavLink[] {
    const config = this.config;
    const links = Array.isArray(config?.navLinks) ? config?.navLinks ?? [] : [];
    return links.filter(
      (link): link is DocsHeaderNavLink =>
        Boolean(link) &&
        typeof link.label === "string" &&
        typeof link.url === "string" &&
        link.label.trim().length > 0 &&
        link.url.trim().length > 0
    );
  }

  ngOnInit(): void {
    this.theme = this.currentTheme();
  }

  isExternal(url: string): boolean {
    return /^(https?:|mailto:|tel:)/i.test(url);
  }

  /** @description Toggles between the light and dark themes. */
  toggleTheme(): void {
    this.setTheme(this.theme === "dark" ? "light" : "dark");
  }

  /**
   * @description Applies one of the offered themes.
   * @param {string} value - the `data-theme` value to activate.
   */
  selectTheme(value: string): void {
    this.setTheme(value);
  }

  /** @description Opens the shared command palette search dialog. */
  focusSearch(): void {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent("docs-search-open"));
  }

  /** @description Accessible label for the theme picker control. */
  themeLabel(): string {
    return "Documentation theme";
  }

  private get config(): DocsBrandConfig | undefined {
    const value = (globalThis as { __DOCAF_DOCS_CONFIG__?: DocsBrandConfig })
      .__DOCAF_DOCS_CONFIG__;
    return value && typeof value === "object" ? value : undefined;
  }

  private currentTheme(): string {
    if (typeof document !== "undefined") {
      const declared = document.documentElement.getAttribute("data-theme");
      if (declared && declared.trim().length) return declared;
    }
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }
    return "light";
  }

  private setTheme(theme: string): void {
    this.theme = theme;
    if (typeof document !== "undefined")
      document.documentElement.setAttribute("data-theme", theme);
    try {
      globalThis.localStorage?.setItem("docs-theme", theme);
    } catch {
      // Storage is optional; the theme still applies for this session.
    }
  }
}
