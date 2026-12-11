import { AfterViewInit, Component, NgZone, OnDestroy } from "@angular/core";
import { RouterLink } from "@angular/router";
import { DocsBlockBase } from "../docs-block-base";

/**
 * @description Renders the "On this page" table of contents of the current page.
 * @summary Native target of the "docs.toc" element: renders the optional
 * heading (defaulting to "On this page") and the ordered anchor entries derived
 * from the page's titled sections. Tracks the section currently in view and
 * exposes it with aria-current="location".
 * @component DocsTocComponent
 * @story ./docs-toc.stories.ts
 * @story-export Default
 * @example
 * <docs-toc [items]="[{ label: 'Methods', anchor: 'section-methods' }]"></docs-toc>
 * @category Components
 */
@Component({
  selector: "docs-toc",
  standalone: true,
  imports: [
    RouterLink
  ],
  templateUrl: "./docs-toc.component.html",
  styleUrl: "./docs-toc.component.css",
})
export class DocsTocComponent extends DocsBlockBase implements AfterViewInit, OnDestroy {

  /** @description Anchor of the section currently scrolled into view. */
  activeAnchor?: string;

  private scrolling = false;
  private readonly onScroll = (): void => {
    if (this.scrolling) return;
    this.scrolling = true;
    const run = (): void => {
      this.scrolling = false;
      this.updateActive();
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
    else setTimeout(run, 50);
  };

  constructor(private readonly zone: NgZone) {
    super();
  }

  get title(): string {
    return this.childText("title") || "On this page";
  }

  get landmarkLabel(): string {
    const custom = this.childText("title");
    return custom ? `On this page: ${custom}` : "On this page";
  }

  get entries(): { label: string; anchor?: string; level?: number }[] {
    return (this.listValue as { label: string; anchor?: string; level?: number }[]).filter(
      (item) => Boolean(item) && typeof item === "object"
    );
  }

  /** @description Subscribes to window scroll outside Angular and syncs the active anchor. */
  ngAfterViewInit(): void {
    if (typeof window === "undefined") return;
    this.zone.runOutsideAngular(() =>
      window.addEventListener("scroll", this.onScroll, { passive: true })
    );
    this.zone.run(() => this.updateActive());
  }

  /** @description Removes the scroll listener. */
  ngOnDestroy(): void {
    if (typeof window !== "undefined")
      window.removeEventListener("scroll", this.onScroll);
  }

  private updateActive(): void {
    if (typeof document === "undefined") return;
    const header = 88;
    let active: string | undefined;
    for (const entry of this.entries) {
      if (!entry.anchor) continue;
      const element = document.getElementById(entry.anchor);
      if (!element) continue;
      if (element.getBoundingClientRect().top <= header) active = entry.anchor;
    }
    if (!active) {
      const first = this.entries.find((entry) => entry.anchor);
      active = first?.anchor;
    }
    if (active !== this.activeAnchor) this.activeAnchor = active;
  }

}
