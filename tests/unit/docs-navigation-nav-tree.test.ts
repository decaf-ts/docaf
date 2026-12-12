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

import { DocsNavTreeComponent } from "../../src/for-angular/components";

interface NavItem {
  uid: string;
  label: string;
  route?: string;
  children?: NavItem[];
}

function setLocation(hash: string): void {
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: { hash, pathname: "/" },
  });
}

function group(
  uid: string,
  label: string,
  children: NavItem[]
): NavItem {
  return { uid, label, children };
}

afterEach(() => {
  delete (globalThis as { location?: unknown }).location;
});

describe("DocsNavTreeComponent navigation state", () => {
  it("marks only the active route with aria-current semantics", () => {
    setLocation("#/docs/components/DocsBrandComponent");
    const tree = new DocsNavTreeComponent();

    expect(
      tree.isActive({ route: "/docs/components/DocsBrandComponent" })
    ).toBe(true);
    expect(
      tree.isActive({ route: "/docs/components/DocsCodeComponent" })
    ).toBe(false);
    expect(tree.isActive({ route: undefined })).toBe(false);
    expect(tree.isActive({})).toBe(false);
  });

  it("auto-expands ancestors of the active route even past the small-group default", () => {
    setLocation("#/docs/components/DocsBrandComponent");
    const tree = new DocsNavTreeComponent();
    const active: NavItem = {
      uid: "leaf:brand",
      label: "DocsBrandComponent",
      route: "/docs/components/DocsBrandComponent",
    };
    const sibling = (index: number): NavItem => ({
      uid: `leaf:sibling:${index}`,
      label: `Sibling ${index}`,
      route: `/docs/components/Sibling${index}`,
    });
    const components = group("group:components", "Components", [
      sibling(1),
      active,
      sibling(2),
      sibling(3),
      sibling(4),
    ]);
    const innermost = group("group:innermost", "Inner", [
      sibling(5),
      active,
      sibling(6),
      sibling(7),
    ]);
    const middle = group("group:middle", "Middle", [
      innermost,
      sibling(8),
      sibling(9),
      sibling(10),
    ]);
    const root = group("group:root", "Root", [
      middle,
      sibling(11),
      sibling(12),
      sibling(13),
    ]);

    expect(tree.isExpanded(components)).toBe(true);
    expect(tree.isExpanded(root)).toBe(true);
    expect(tree.isExpanded(middle)).toBe(true);
    expect(tree.isExpanded(innermost)).toBe(true);
  });

  it("does not auto-expand unrelated groups with more than three children", () => {
    setLocation("#/docs/components/DocsBrandComponent");
    const tree = new DocsNavTreeComponent();
    const unrelated = group("group:unrelated:tree", "Unrelated", [
      { uid: "u1", label: "One", route: "/docs/one" },
      { uid: "u2", label: "Two", route: "/docs/two" },
      { uid: "u3", label: "Three", route: "/docs/three" },
      { uid: "u4", label: "Four", route: "/docs/four" },
    ]);

    expect(tree.isExpanded(unrelated)).toBe(false);
  });

  it("delegates toggle to the shared store so disclosure persists", () => {
    setLocation("#/docs/components/DocsBrandComponent");
    const tree = new DocsNavTreeComponent();
    const components = group("group:toggle:components", "Components", [
      {
        uid: "toggle:active",
        label: "DocsBrandComponent",
        route: "/docs/components/DocsBrandComponent",
      },
      { uid: "toggle:1", label: "One", route: "/docs/one" },
      { uid: "toggle:2", label: "Two", route: "/docs/two" },
      { uid: "toggle:3", label: "Three", route: "/docs/three" },
    ]);

    expect(tree.isExpanded(components)).toBe(true);
    tree.toggle(components);
    expect(tree.isExpanded(components)).toBe(false);
    tree.toggle(components);
    expect(tree.isExpanded(components)).toBe(true);
  });
});
