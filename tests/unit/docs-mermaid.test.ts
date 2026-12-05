import { renderMarkdown } from "../../src/for-angular/components/docs-shared";

function fence(language: string, body: readonly string[]): string {
  return ["```" + language, ...body, "```"].join("\n");
}

describe("renderMarkdown mermaid fences", () => {
  it("renders a mermaid fence as a mermaid code block", () => {
    const html = renderMarkdown(
      fence("mermaid", ["graph TD", '  A["<node>"] --> B'])
    );

    expect(html).toContain(
      '<pre class="docs-mermaid" data-mermaid="true"><code class="language-mermaid">'
    );
    expect(html).toContain("graph TD");
    expect(html).toContain("A[&quot;&lt;node&gt;&quot;] --&gt; B");
    expect(html).toContain("</code></pre>");
  });

  it("does not apply syntax highlighting to mermaid blocks", () => {
    const html = renderMarkdown(
      fence("mermaid", ["sequenceDiagram", "  Alice->>Bob: Hi"])
    );

    expect(html).not.toContain("docs-tok-");
    expect(html).not.toContain('<pre class="docs-code">');
    expect(html).toContain("Alice-&gt;&gt;Bob: Hi");
  });

  it("keeps non-mermaid fences highlighted", () => {
    const html = renderMarkdown(fence("ts", ["const value = 1;"]));

    expect(html).toContain('<pre class="docs-code"><code>');
    expect(html).toContain("docs-tok-keyword");
    expect(html).toContain(">const<");
    expect(html).not.toContain("docs-mermaid");
  });
});
