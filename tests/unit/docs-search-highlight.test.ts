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

jest.mock("@angular/router", () => ({
  RouterLink: class RouterLink {},
  Router: class Router {},
}));

import { DocsSearchPaletteComponent } from "../../src/for-angular/components/docs-search/docs-search.component";

function palette(term: string): DocsSearchPaletteComponent {
  const component = new DocsSearchPaletteComponent({
    navigateByUrl: () => undefined,
  } as never);
  component.update(term);
  return component;
}

function onlyMarkMarkup(html: string): string {
  return html.replace(/<\/?mark>/g, "");
}

describe("DocsSearchPaletteComponent.highlight", () => {
  it("escapes hostile img markup and only introduces <mark> tags", () => {
    const html = palette("img").highlight("<img src=x onerror=alert(1)>");

    expect(html).toContain("<mark>img</mark>");
    expect(html).toContain("&lt;");
    expect(html).toContain("&gt;");
    expect(html).not.toContain("<img");
    expect(onlyMarkMarkup(html)).not.toMatch(/[<>]/);
  });

  it("escapes hostile script markup even when the match repeats", () => {
    const html = palette("SCRIPT").highlight("<script>alert(1)</script>");

    expect(html).not.toContain("<script");
    expect(html).not.toContain("</script>");
    expect(html.match(/<mark>script<\/mark>/g)).toHaveLength(2);
    expect(onlyMarkMarkup(html)).not.toMatch(/[<>]/);
  });

  it("escapes ampersands without leaking markup", () => {
    const html = palette("b").highlight("a&b");

    expect(html).toBe("a&amp;<mark>b</mark>");
    expect(onlyMarkMarkup(html)).not.toMatch(/[<>]/);
  });

  it("escapes quotes in the surrounding text", () => {
    const html = palette("hello").highlight('He said "hello" & left');

    expect(html).toContain("&quot;");
    expect(html).toContain("&amp;");
    expect(html).not.toContain('"');
    expect(html).toContain("<mark>hello</mark>");
    expect(onlyMarkMarkup(html)).not.toMatch(/[<>]/);
  });

  it("treats regex metacharacters in the term literally", () => {
    const html = palette(".").highlight("a.b*c");

    expect(html).toBe("a<mark>.</mark>b*c");
    expect(onlyMarkMarkup(html)).not.toMatch(/[<>]/);
  });

  it("does not match a wildcard when the term contains a dot", () => {
    expect(palette("a.b").highlight("axb")).toBe("axb");
    expect(palette("a.b").highlight("a.b*c")).toBe("<mark>a.b</mark>*c");
  });

  it("does not throw on unbalanced regex metacharacters in the term", () => {
    expect(palette("(").highlight("a(b)c")).toBe("a<mark>(</mark>b)c");
  });

  it("treats a hostile term as literal text and escapes it", () => {
    const html = palette("<img").highlight("<img src=x onerror=alert(1)>");

    expect(html).not.toContain("<mark>");
    expect(html).not.toContain("<img");
    expect(onlyMarkMarkup(html)).not.toMatch(/[<>]/);
  });

  it("escapes the raw text when no term is set", () => {
    expect(palette("").highlight("<b>bold</b> & more")).toBe(
      "&lt;b&gt;bold&lt;/b&gt; &amp; more"
    );
  });

  it("returns an empty string for undefined input", () => {
    expect(palette("x").highlight(undefined)).toBe("");
  });
});
