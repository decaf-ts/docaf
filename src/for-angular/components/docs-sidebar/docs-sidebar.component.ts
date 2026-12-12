import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
} from "@angular/core";
import { ComponentRendererComponent } from "@decaf-ts/for-angular";
import { docsNavigationState } from "../../runtime/DocsNavigationStateService";
import { DocsBlockBase } from "../docs-block-base";
import { DocsSlot } from "../../plugins/docs-slot.directive";

/**
 * @description Renders the documentation sidebar wrapper.
 * @summary Native target of the "docs.sidebar" layout element: hosts the
 * navigation view (search plus navigation items) and any extra child blocks.
 * The actual entries come from the navigation records built by DocsPageService.
 * Remembers the sidebar's scroll offset through the shared
 * {@link DocsNavigationStateService} so it is restored after navigating to
 * another page instead of snapping back to the top.
 * @component DocsSidebarComponent
 * @story ./docs-sidebar.stories.ts
 * @story-export Default
 * @example
 * <docs-sidebar [value]="navigationView"></docs-sidebar>
 * @category Components
 */
@Component({
  selector: "docs-sidebar",
  standalone: true,
  imports: [DocsSlot, ComponentRendererComponent],
  templateUrl: "./docs-sidebar.component.html",
  styleUrl: "./docs-sidebar.component.css",
})
export class DocsSidebarComponent
  extends DocsBlockBase
  implements AfterViewInit, OnDestroy
{
  @ViewChild("sidebar", { static: false })
  private sidebar?: ElementRef<HTMLElement>;

  private get navState() {
    return docsNavigationState();
  }

  /**
   * @description Restores the saved sidebar scroll position after the view is
   * created.
   * @summary Runs once the sidebar element exists: scrolls to the persisted
   * offset, or reveals the active navigation item when there is no saved offset
   * (deep link or fresh page).
   * @returns {void}
   */
  ngAfterViewInit(): void {
    this.restoreScroll();
  }

  /**
   * @description Persists the sidebar scroll offset before the component is
   * destroyed.
   * @summary Only records the offset while the element is still connected;
   * Angular detaches the layout before destroying it on route changes, so
   * reading a detached `scrollTop` would report 0 and clobber the value the next
   * page should restore.
   * @returns {void}
   */
  ngOnDestroy(): void {
    const element = this.sidebar?.nativeElement;
    // Angular destroys the page layout's sidebar after detaching it on a route
    // change; reading scrollTop then yields 0 and would clobber the offset the
    // next page should restore. Only persist while the element is still live.
    if (element?.isConnected) this.navState.scrollTop = element.scrollTop;
  }

  /**
   * @description Records the sidebar scroll offset as the user scrolls.
   * @param {Event} event - the sidebar's scroll event.
   * @returns {void}
   */
  onScroll(event: Event): void {
    const target = event.target as HTMLElement | null;
    if (target) this.navState.scrollTop = target.scrollTop;
  }

  private restoreScroll(): void {
    const element = this.sidebar?.nativeElement;
    if (!element) return;
    const container = this.scrollContainer(element);
    const top = this.navState.scrollTop;
    const apply = (): void => {
      if (this.sidebar?.nativeElement !== element) return;
      if (top > 0) {
        container.scrollTop = top;
        return;
      }
      // No saved offset (for example a deep link or a fresh page): keep the
      // active item inside the nearest scroll viewport without moving the page
      // itself. On narrow screens that viewport is the drawer panel wrapping
      // the sidebar, not the sidebar element.
      this.revealActive(element);
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(apply);
    else apply();
  }

  private revealActive(element: HTMLElement): void {
    const active = element.querySelector<HTMLElement>(
      'a[aria-current="page"], a.docs-nav-active'
    );
    if (!active) return;
    const container = this.scrollContainer(element);
    const box = container.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    if (rect.top >= box.top && rect.bottom <= box.bottom) return;
    container.scrollTop += rect.top - box.top - 8;
  }

  private scrollContainer(element: HTMLElement): HTMLElement {
    let current: HTMLElement | null = element;
    while (current) {
      if (
        typeof getComputedStyle === "function" &&
        current.scrollHeight > current.clientHeight + 1 &&
        /(auto|scroll)/.test(getComputedStyle(current).overflowY)
      ) {
        return current;
      }
      current = current.parentElement;
    }
    return element;
  }
}
