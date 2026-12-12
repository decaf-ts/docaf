jest.mock("@angular/core", () => {
  const decorator = () => () => undefined;
  class InjectionToken {
    constructor(public readonly description: string) {}
  }
  return {
    Component: decorator,
    Directive: decorator,
    Injectable: decorator,
    Inject: decorator,
    Input: decorator,
    Output: decorator,
    ViewChild: decorator,
    HostListener: decorator,
    InjectionToken,
  };
});

jest.mock("@angular/common", () => ({
  CommonModule: class CommonModule {},
}));

jest.mock("@angular/platform-browser", () => ({
  DomSanitizer: class DomSanitizer {},
  SafeResourceUrl: class SafeResourceUrl {},
}));

jest.mock("@angular/router", () => ({
  RouterLink: class RouterLink {},
  Router: class Router {},
  NavigationEnd: class NavigationEnd {},
}));

jest.mock("@decaf-ts/for-angular", () => {
  class LayoutComponent {}
  class ComponentRendererComponent {}
  class NgxRenderingEngine {}
  return { LayoutComponent, ComponentRendererComponent, NgxRenderingEngine };
});

import { DocsSidebarComponent } from "../../src/for-angular/components";
import { docsNavigationState } from "../../src/for-angular/runtime/DocsNavigationStateService";

interface FakeRect {
  top: number;
  bottom: number;
}

interface FakeElement {
  scrollTop: number;
  isConnected: boolean;
  querySelector: (selector: string) => FakeActive | null;
  getBoundingClientRect: () => FakeRect;
}

interface FakeActive {
  getBoundingClientRect: () => FakeRect;
}

function fakeElement(options: {
  activeRect?: FakeRect;
  boxRect?: FakeRect;
} ): FakeElement {
  const active: FakeActive | null = options.activeRect
    ? { getBoundingClientRect: () => options.activeRect as FakeRect }
    : null;
  return {
    scrollTop: 0,
    isConnected: true,
    querySelector: (selector: string) =>
      selector.includes("aria-current") ? active : null,
    getBoundingClientRect: () => options.boxRect ?? { top: 0, bottom: 300 },
  };
}

function mount(
  component: DocsSidebarComponent,
  element: FakeElement
): void {
  (component as unknown as { sidebar: { nativeElement: FakeElement } }).sidebar =
    { nativeElement: element };
}

beforeEach(() => {
  jest.useFakeTimers();
  (globalThis as { requestAnimationFrame?: (callback: () => void) => number })
    .requestAnimationFrame = (callback: () => void) => {
    callback();
    return 0;
  };
});

afterEach(() => {
  jest.useRealTimers();
  delete (
    globalThis as { requestAnimationFrame?: unknown }
  ).requestAnimationFrame;
  delete (globalThis as { location?: unknown }).location;
  docsNavigationState().scrollTop = 0;
});

describe("DocsSidebarComponent navigation state", () => {
  it("restores the saved sidebar scroll offset", () => {
    docsNavigationState().scrollTop = 240;
    const component = new DocsSidebarComponent();
    const element = fakeElement({});
    mount(component, element);

    component.ngAfterViewInit();

    expect(element.scrollTop).toBe(240);
  });

  it("reveals the active item when no scroll offset was saved", () => {
    docsNavigationState().scrollTop = 0;
    const component = new DocsSidebarComponent();
    const element = fakeElement({
      boxRect: { top: 0, bottom: 300 },
      activeRect: { top: 360, bottom: 400 },
    });
    mount(component, element);

    component.ngAfterViewInit();

    expect(element.scrollTop).toBe(352);
  });

  it("leaves the sidebar alone when the active item is already visible or absent", () => {
    docsNavigationState().scrollTop = 0;
    const visible = new DocsSidebarComponent();
    const visibleElement = fakeElement({
      boxRect: { top: 0, bottom: 300 },
      activeRect: { top: 40, bottom: 80 },
    });
    mount(visible, visibleElement);
    visible.ngAfterViewInit();
    expect(visibleElement.scrollTop).toBe(0);

    const withoutActive = new DocsSidebarComponent();
    const emptyElement = fakeElement({});
    mount(withoutActive, emptyElement);
    withoutActive.ngAfterViewInit();
    expect(emptyElement.scrollTop).toBe(0);
  });

  it("records scroll changes and the final offset while the element is connected", () => {
    const state = docsNavigationState();
    state.scrollTop = 0;
    const component = new DocsSidebarComponent();
    const element = fakeElement({});
    mount(component, element);

    component.onScroll({ target: element } as unknown as Event);
    expect(state.scrollTop).toBe(0);

    element.scrollTop = 180;
    component.onScroll({ target: element } as unknown as Event);
    expect(state.scrollTop).toBe(180);

    element.scrollTop = 260;
    component.ngOnDestroy();
    expect(state.scrollTop).toBe(260);
  });

  it("does not clobber the saved offset when the sidebar element is already detached", () => {
    const state = docsNavigationState();
    state.scrollTop = 200;
    const component = new DocsSidebarComponent();
    const element = fakeElement({});
    element.isConnected = false;
    mount(component, element);

    component.ngOnDestroy();

    expect(state.scrollTop).toBe(200);
  });
});
