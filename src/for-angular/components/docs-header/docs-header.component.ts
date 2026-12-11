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
 * accessible light/dark theme toggle. The toggle persists the choice in
 * localStorage and reflects it on the document root so a reload keeps the
 * selected theme.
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
  theme: "light" | "dark" = "light";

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

  toggleTheme(): void {
    this.setTheme(this.theme === "dark" ? "light" : "dark");
  }

  focusSearch(): void {
    if (typeof document === "undefined") return;
    const input = document.querySelector<HTMLInputElement>(".docs-search-input");
    if (!input) return;
    input.scrollIntoView({ block: "nearest", behavior: "smooth" });
    input.focus();
  }

  themeLabel(): string {
    return this.theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  }

  private get config(): DocsBrandConfig | undefined {
    const value = (globalThis as { __DOCAF_DOCS_CONFIG__?: DocsBrandConfig })
      .__DOCAF_DOCS_CONFIG__;
    return value && typeof value === "object" ? value : undefined;
  }

  private currentTheme(): "light" | "dark" {
    if (typeof document !== "undefined") {
      const declared = document.documentElement.getAttribute("data-theme");
      if (declared === "light" || declared === "dark") return declared;
    }
    if (typeof window !== "undefined" && window.matchMedia) {
      return window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    }
    return "light";
  }

  private setTheme(theme: "light" | "dark"): void {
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
