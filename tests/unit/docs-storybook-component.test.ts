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
}));

import { DocsStorybookComponent } from "../../src/for-angular/components/docs-storybook/docs-storybook.component";
import type { DocsPreviewEntry } from "../../src/ui/views/DocsViews";

const DOCS_ORIGIN = "https://docs.example.test";
const STORYBOOK_ORIGIN = "https://stories.example.test";

const sanitizer = {
  calls: [] as string[],
  bypassSecurityTrustResourceUrl(url: string): unknown {
    this.calls.push(url);
    return url;
  },
};

function setLocation(href: string): void {
  Object.defineProperty(globalThis, "location", {
    value: { href, origin: new URL(href).origin },
    configurable: true,
    writable: true,
  });
}

function setConfig(value: unknown): void {
  (
    globalThis as { __DOCAF_DOCS_CONFIG__?: unknown }
  ).__DOCAF_DOCS_CONFIG__ = value;
}

function componentFor(iframeUrl?: string): DocsStorybookComponent {
  const component = new DocsStorybookComponent(sanitizer as never);
  const preview: DocsPreviewEntry = {
    uid: "card--fancy",
    title: "Card",
    framework: "angular",
    entry: "card--fancy",
    kind: "storybook",
    initialProps: {},
    controls: [],
    events: [],
    ...(iframeUrl === undefined ? {} : { iframeUrl }),
  };
  component.value = preview;
  return component;
}

describe("DocsStorybookComponent iframe hardening", () => {
  beforeEach(() => {
    sanitizer.calls = [];
    setLocation(`${DOCS_ORIGIN}/app/`);
  });

  afterEach(() => {
    delete (globalThis as { location?: unknown }).location;
    delete (globalThis as { __DOCAF_DOCS_CONFIG__?: unknown })
      .__DOCAF_DOCS_CONFIG__;
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "//evil.example/x",
    "http://evil.example/x",
    "file:///etc/passwd",
  ])("rejects unsafe iframe URL %s", (url) => {
    setConfig({ storybookOrigins: [STORYBOOK_ORIGIN] });

    const component = componentFor(url);

    expect(component.iframeUrl).toBeUndefined();
    expect(component.safeIframeUrl).toBeUndefined();
    expect(sanitizer.calls).toEqual([]);
  });

  it("rejects a non-allowlisted https origin when an allowlist is configured", () => {
    setConfig({ storybookOrigins: [STORYBOOK_ORIGIN] });

    const component = componentFor("https://evil.example/iframe.html?id=x");

    expect(component.iframeUrl).toBeUndefined();
    expect(sanitizer.calls).toEqual([]);
  });

  it("accepts the configured https Storybook origin", () => {
    setConfig({ storybookOrigins: [STORYBOOK_ORIGIN] });
    const url = `${STORYBOOK_ORIGIN}/iframe.html?id=card--fancy`;

    const component = componentFor(url);

    expect(component.iframeUrl).toBe(url);
    expect(component.safeIframeUrl).toBeDefined();
    expect(sanitizer.calls).toEqual([url]);
  });

  it("rejects any cross-origin URL when no allowlist is configured", () => {
    const url = "https://cdn.example.test/iframe.html?id=card--fancy";

    const component = componentFor(url);

    expect(component.iframeUrl).toBeUndefined();
    expect(component.safeIframeUrl).toBeUndefined();
    expect(sanitizer.calls).toEqual([]);
  });

  it("accepts a same-origin URL when no allowlist is configured", () => {
    const url = `${DOCS_ORIGIN}/storybook/iframe.html?id=card--fancy`;

    const component = componentFor(url);

    expect(component.iframeUrl).toBe(url);
    expect(component.safeIframeUrl).toBeDefined();
    expect(sanitizer.calls).toEqual([url]);
  });

  it("keeps an opaque-origin sandbox for a same-origin Storybook", () => {
    setConfig({ storybookOrigins: [DOCS_ORIGIN] });
    const component = componentFor(
      `${DOCS_ORIGIN}/storybook/iframe.html?id=card--fancy`
    );

    expect(component.sameOrigin).toBe(true);
    expect(component.iframeSandbox).toBe("allow-scripts");
    expect(component.iframeSandbox).not.toContain("allow-same-origin");
  });

  it("uses the same opaque-origin sandbox for a cross-origin Storybook", () => {
    setConfig({ storybookOrigins: [STORYBOOK_ORIGIN] });
    const component = componentFor(
      `${STORYBOOK_ORIGIN}/iframe.html?id=card--fancy`
    );

    expect(component.sameOrigin).toBe(false);
    expect(component.iframeSandbox).toBe("allow-scripts");
  });

  it("uses the safe cross-origin sandbox when location is unavailable (SSR)", () => {
    delete (globalThis as { location?: unknown }).location;
    setConfig({ storybookOrigins: [STORYBOOK_ORIGIN] });
    const component = componentFor(
      `${STORYBOOK_ORIGIN}/iframe.html?id=card--fancy`
    );

    expect(component.iframeUrl).toBe(
      `${STORYBOOK_ORIGIN}/iframe.html?id=card--fancy`
    );
    expect(component.sameOrigin).toBe(false);
    expect(component.iframeSandbox).toBe("allow-scripts");
  });

  it("keeps the unconfigured path when no iframe URL is resolved", () => {
    const component = componentFor();

    expect(component.isRenderable).toBe(true);
    expect(component.iframeUrl).toBeUndefined();
    expect(component.safeIframeUrl).toBeUndefined();
  });
});

describe("DocsStorybookComponent safe iframe URL caching", () => {
  interface SanitizedResource {
    url: string;
  }

  let resources: SanitizedResource[];

  const cachingSanitizer = {
    bypassSecurityTrustResourceUrl(url: string): SanitizedResource {
      const resource = { url };
      resources.push(resource);
      return resource;
    },
  };

  function componentForUrl(iframeUrl: string): DocsStorybookComponent {
    const component = new DocsStorybookComponent(cachingSanitizer as never);
    component.value = {
      uid: "card--fancy",
      title: "Card",
      framework: "angular",
      entry: "card--fancy",
      kind: "storybook",
      initialProps: {},
      controls: [],
      events: [],
      iframeUrl,
    } satisfies DocsPreviewEntry;
    return component;
  }

  beforeEach(() => {
    resources = [];
    setLocation(`${DOCS_ORIGIN}/app/`);
    setConfig({ storybookOrigins: [STORYBOOK_ORIGIN] });
  });

  afterEach(() => {
    delete (globalThis as { location?: unknown }).location;
    delete (globalThis as { __DOCAF_DOCS_CONFIG__?: unknown })
      .__DOCAF_DOCS_CONFIG__;
  });

  it("returns the same SafeResourceUrl for an unchanged URL", () => {
    const url = `${STORYBOOK_ORIGIN}/iframe.html?id=card--fancy`;
    const component = componentForUrl(url);

    const first = component.safeIframeUrl;
    const second = component.safeIframeUrl;

    expect(first).toBeDefined();
    expect(second).toBe(first);
    expect(resources).toHaveLength(1);
    expect(resources[0].url).toBe(url);
  });

  it("re-sanitizes after the iframe URL changes", () => {
    const component = componentForUrl(
      `${STORYBOOK_ORIGIN}/iframe.html?id=card--fancy`
    );
    const first = component.safeIframeUrl;

    const next = `${STORYBOOK_ORIGIN}/iframe.html?id=card--simple`;
    component.value = {
      ...(component.value as DocsPreviewEntry),
      iframeUrl: next,
    };
    const second = component.safeIframeUrl;

    expect(second).toBeDefined();
    expect(second).not.toBe(first);
    expect(resources).toHaveLength(2);
    expect(resources.map((resource) => resource.url)).toEqual([
      `${STORYBOOK_ORIGIN}/iframe.html?id=card--fancy`,
      next,
    ]);
  });
});
