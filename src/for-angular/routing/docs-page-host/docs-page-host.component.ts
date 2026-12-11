import { CommonModule } from "@angular/common";
import { NotFoundError } from "@decaf-ts/db-decorators";
import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
} from "@angular/core";
import { NavigationEnd, Router, RouterLink } from "@angular/router";
import { ModelRendererComponent } from "@decaf-ts/for-angular";
import { filter, Subscription } from "rxjs";
import type { DocsSiteLayout } from "../../../ui/layouts/DocsSiteLayout";
import {
  DocsPageContextService,
  type DocsSlotContext,
} from "../../plugins/context";
import { DocsSlot } from "../../plugins/docs-slot.directive";
import { DocsAngularRuntime } from "../../runtime/DocsAngularRuntime";

/**
 * @description Angular route host component that renders a docs page layout for the current route.
 * @summary Standalone component (`docs-page-host`) used as the catch-all route target of the
 * static docs application. On init it subscribes to router `NavigationEnd` events and loads the
 * matching {@link DocsSiteLayout} from the {@link DocsAngularRuntime} page service (initializing
 * the runtime on first use); repeated routes are skipped. Renders the layout through the Decaf
 * model renderer, a dedicated not-found view when the route resolves to no page, or a
 * loading/error placeholder while the snapshot is unavailable, and cleans up its subscription
 * on destroy.
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant Router as Angular Router
 *   participant Host as DocsPageHostComponent
 *   participant Runtime as DocsAngularRuntime
 *   participant Service as DocsPageService
 *   Router->>Host: NavigationEnd(urlAfterRedirects)
 *   activate Host
 *   Host->>Host: skip when route is unchanged
 *   Host->>Runtime: initialize()
 *   Runtime-->>Host: DocsPageService
 *   Host->>Service: resolveLayout(route)
 *   Service-->>Host: DocsSiteLayout
 *   Host->>Host: publishContext(layout)
 *   Host-->>Router: render layout through the model renderer
 *   deactivate Host
 * @component DocsPageHostComponent
 * @story ./docs-page-host.stories.ts
 * @story-export Default
 * @example
 * // app.routes.ts - catch-all route of the static docs application
 * { path: "**", component: DocsPageHostComponent }
 * @category Routing
 * @class DocsPageHostComponent
 */
@Component({
  selector: "docs-page-host",
  standalone: true,
  imports: [CommonModule, ModelRendererComponent, DocsSlot, RouterLink],
  templateUrl: "./docs-page-host.component.html",
  styleUrl: "./docs-page-host.component.css",
})
export class DocsPageHostComponent implements OnInit, OnDestroy {
  /** @description The resolved site layout for the current route, when loaded. */
  layout?: DocsSiteLayout;
  /** @description Error message from the last failed layout resolution, if any. */
  error?: string;
  /** @description Whether the current route is unknown. */
  notFound = false;
  /** @description The raw route that produced the 404 view. */
  notFoundRoute = "";

  private subscription?: Subscription;
  private currentRoute?: string;

  constructor(
    private readonly runtime: DocsAngularRuntime,
    private readonly router: Router,
    private readonly changeDetector: ChangeDetectorRef,
    private readonly pageContext: DocsPageContextService
  ) {}

  /**
   * @description Loads the layout for the initial route and subscribes to navigation.
   * @summary Subscribes to router `NavigationEnd` events so each navigation
   * reloads the layout, then resolves the layout for the current URL once.
   * @returns {Promise<void>} resolves when the initial layout load finishes.
   */
  async ngOnInit(): Promise<void> {
    this.subscription = this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe((event) => void this.load(event.urlAfterRedirects));
    await this.load(this.router.url);
  }

  /**
   * @description Unsubscribes from router events.
   * @returns {void}
   */
  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }

  /** @description Slot context for the site-layout outlet. */
  get siteSlotContext(): DocsSlotContext {
    const layout = this.layout;
    return {
      slot: "docs.layout.site",
      route: layout?.route,
      pageUid: layout?.pageUid,
      pageKind: layout?.body?.content?.kind,
    };
  }

  /** @description Opens the shared command palette search dialog from the 404 view. */
  openSearch(): void {
    if (typeof window === "undefined") return;
    window.dispatchEvent(new CustomEvent("docs-search-open"));
  }

  private publishContext(layout: DocsSiteLayout): void {
    this.pageContext.set({
      route: layout.route,
      pageUid: layout.pageUid,
      pageKind: layout.body?.content?.kind,
    });
  }

  private async load(route: string): Promise<void> {
    if (route === this.currentRoute) return;
    this.currentRoute = route;
    this.error = undefined;
    this.notFound = false;
    try {
      const service = await this.runtime.initialize();
      this.layout = await service.resolveLayout(route);
      this.publishContext(this.layout);
    } catch (error) {
      this.layout = undefined;
      this.pageContext.clear();
      if (error instanceof NotFoundError) {
        this.notFound = true;
        this.notFoundRoute = route;
      } else {
        this.error = (error as Error).message ?? String(error);
      }
    }
    this.changeDetector.detectChanges();
  }
}
