import {
  Component,
  OnDestroy,
  SimpleChanges,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import { DomSanitizer, SafeResourceUrl } from "@angular/platform-browser";
import { DocsPreviewEntry } from "../../../ui/views/DocsViews";
import { DocsBlockBase } from "../docs-block-base";
import { fieldValue } from "../docs-shared";

interface DocsStorybookConfig {
  storybookOrigins?: unknown;
}

interface DocsLocation {
  href: string;
  origin: string;
}

/**
 * @description Renders a Storybook story in a sandboxed, lazy iframe.
 * @summary Native target of the "docs.storybook" element. Resolves the
 * storybook preview entry (story id, optional file/export, and resolved iframe
 * URL) from the block value or child fields, then renders a responsive iframe
 * with `sandbox="allow-scripts"`, `referrerpolicy="no-referrer"` and
 * `loading="lazy"`. The frame is deliberately given an opaque origin even when
 * the Storybook URL shares the docs origin, so framed content cannot reach
 * `window.parent`, `parent.localStorage`, or strip its own sandbox. That makes
 * Storybook's module/resource loads cross-origin, so the hosting environment
 * must send `Access-Control-Allow-Origin` for the storybook assets (GitHub
 * Pages does this by default; other hosts must configure it). Shows loading and
 * error states, an external-open link, and a readable "not configured" state
 * when no iframe URL was resolved. The frame height is responsive and can be
 * expanded/collapsed.
 * @component DocsStorybookComponent
 * @story ./docs-storybook.stories.ts
 * @story-export Configured
 * @example
 * <docs-storybook [value]="storybookPreviewEntry"></docs-storybook>
 * @category Components
 */
@Component({
  selector: "docs-storybook",
  standalone: true,
  imports: [RouterLink],
  templateUrl: "./docs-storybook.component.html",
  styleUrl: "./docs-storybook.component.css",
})
export class DocsStorybookComponent extends DocsBlockBase implements OnDestroy {
  loading = false;
  error?: string;
  expanded = false;

  private timer?: ReturnType<typeof setTimeout>;
  /** Memoized trust-wrapped iframe URL, rebuilt only when {@link safeUrlSource} changes. */
  private safeUrl?: SafeResourceUrl;
  /** The raw URL {@link safeUrl} was derived from, used to avoid needless re-wrapping. */
  private safeUrlSource?: string;

  constructor(private readonly sanitizer: DomSanitizer) {
    super();
  }

  get preview(): DocsPreviewEntry | undefined {
    if (this.isPreviewEntry(this.value)) return this.value;
    for (const block of this.blocks) {
      const candidate = fieldValue(block);
      if (this.isPreviewEntry(candidate)) return candidate;
    }
    return undefined;
  }

  get isRenderable(): boolean {
    return this.preview?.kind === "storybook";
  }

  get iframeUrl(): string | undefined {
    return this.validatedUrl?.href;
  }

  /**
   * The validated iframe URL wrapped for Angular's `[src]` binding.
   *
   * The wrapped {@link SafeResourceUrl} is memoized and only recomputed when the underlying
   * {@link iframeUrl} changes, so change detection does not hand Angular a fresh object on every
   * cycle and force the iframe to reload. Returns `undefined` when no URL is resolved.
   */
  get safeIframeUrl(): SafeResourceUrl | undefined {
    const url = this.iframeUrl;
    if (!url) return undefined;
    if (url !== this.safeUrlSource) {
      this.safeUrlSource = url;
      this.safeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(url);
    }
    return this.safeUrl;
  }

  /**
   * Whether the validated Storybook iframe shares the docs origin. Informational
   * only: the iframe is always sandboxed with an opaque origin, so this no longer
   * relaxes containment for same-origin builds.
   */
  get sameOrigin(): boolean {
    const url = this.validatedUrl;
    const location = this.currentLocation;
    return Boolean(url && location && url.origin === location.origin);
  }

  /**
   * The sandbox attribute the iframe must use. Always `allow-scripts`: an opaque
   * origin preserves containment for both same-origin and cross-origin content.
   * Angular forbids binding `sandbox` (NG0910), so the template hardcodes this
   * same value; the getter is the single contract the tests assert.
   */
  get iframeSandbox(): string {
    return "allow-scripts";
  }

  get title(): string {
    return this.preview?.title ?? "Storybook story";
  }

  get storyId(): string {
    return this.preview?.entry ?? "";
  }

  get storyName(): string {
    const exported = this.preview?.storybookExport;
    if (exported && exported.trim().length) return exported.trim();
    const id = this.storyId;
    const separator = id.lastIndexOf("--");
    const name = separator >= 0 ? id.slice(separator + 2) : id;
    return name || id;
  }

  get storybookFile(): string | undefined {
    return this.preview?.storybookFile;
  }

  get iframeTitle(): string {
    return `${this.title} — ${this.storyName} (Storybook)`;
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["value"] && !changes["value"].firstChange) this.reset();
  }

  ngOnDestroy(): void {
    this.clearTimer();
  }

  onLoad(): void {
    this.loading = false;
    this.clearTimer();
  }

  onError(): void {
    this.loading = false;
    this.error = "The Storybook story could not be loaded.";
    this.clearTimer();
  }

  toggleExpanded(): void {
    this.expanded = !this.expanded;
  }

  private reset(): void {
    this.clearTimer();
    this.error = undefined;
    this.loading = Boolean(this.iframeUrl);
    this.scheduleTimeout();
  }

  private scheduleTimeout(): void {
    if (!this.loading) return;
    this.timer = setTimeout(() => {
      this.loading = false;
    }, 10000);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }

  private get validatedUrl(): URL | undefined {
    const raw = this.preview?.iframeUrl;
    if (typeof raw !== "string") return undefined;
    const trimmed = raw.trim();
    if (!trimmed.length) return undefined;
    // Reject protocol-relative URLs explicitly; a base URL would otherwise
    // resolve them to the docs scheme and hide the hostile origin.
    if (trimmed.startsWith("//")) return undefined;
    const location = this.currentLocation;
    let url: URL;
    try {
      url = new URL(trimmed, location?.href ?? "https://localhost/");
    } catch {
      return undefined;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
    if (location && url.origin === location.origin) return url;
    if (url.protocol !== "https:") return undefined;
    const origins = this.allowedOrigins;
    if (origins && !origins.includes(url.origin)) return undefined;
    if (!origins || !origins.length) return undefined;
    return url;
  }

  private get allowedOrigins(): string[] | undefined {
    const config = (globalThis as { __DOCAF_DOCS_CONFIG__?: DocsStorybookConfig })
      .__DOCAF_DOCS_CONFIG__;
    const origins = config?.storybookOrigins;
    if (!Array.isArray(origins)) return undefined;
    const normalized: string[] = [];
    for (const origin of origins) {
      if (typeof origin !== "string" || !origin.trim().length) continue;
      try {
        normalized.push(new URL(origin.trim()).origin);
      } catch {
        // Ignore malformed allowlist entries rather than widening access.
      }
    }
    return normalized.length ? normalized : undefined;
  }

  private get currentLocation(): DocsLocation | undefined {
    const location = (globalThis as { location?: Partial<DocsLocation> })
      .location;
    if (
      !location ||
      typeof location.href !== "string" ||
      typeof location.origin !== "string"
    ) {
      return undefined;
    }
    return { href: location.href, origin: location.origin };
  }

  private isPreviewEntry(value: unknown): value is DocsPreviewEntry {
    if (!value || typeof value !== "object") return false;
    return typeof (value as Partial<DocsPreviewEntry>).entry === "string";
  }
}
