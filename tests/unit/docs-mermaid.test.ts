import fs from "node:fs";
import path from "node:path";
import { renderMarkdown } from "../../src/for-angular/components/docs-shared";
import { REPO_ROOT } from "../support/harness";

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

describe("Mermaid browser hydration", () => {
  const directive = fs.readFileSync(
    path.join(
      REPO_ROOT,
      "src",
      "for-angular",
      "components",
      "docs-mermaid",
      "docs-mermaid.directive.ts"
    ),
    "utf8"
  );

  it("scans rendered prose and lazily loads the bundled runtime", () => {
    expect(directive).toContain('selector: "[docsMermaid]"');
    expect(directive).toContain('import("mermaid")');
    expect(directive).toContain("pre.docs-mermaid");
  });

  it("renders with strict security, theme awareness, and an error fallback", () => {
    expect(directive).toContain('securityLevel: "strict"');
    expect(directive).toContain("data-theme");
    expect(directive).toContain("docs-mermaid-error-message");
    expect(directive).toContain('setAttribute("role", "img")');
  });
});
