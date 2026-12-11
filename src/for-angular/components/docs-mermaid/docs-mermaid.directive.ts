import {
  AfterViewChecked,
  Directive,
  ElementRef,
  NgZone,
  OnDestroy,
} from "@angular/core";

interface MermaidRenderResult {
  svg: string;
  bindFunctions?: (element: Element) => void;
}

interface MermaidApi {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<MermaidRenderResult>;
}

const MERMAID_BLOCK = "pre.docs-mermaid";
const MERMAID_FIGURE = "figure.docs-mermaid-rendered";
const THEME_ATTRIBUTE = "data-theme";
const RENDERED_CLASS = "docs-mermaid-rendered";

let mermaidModule: Promise<MermaidApi> | undefined;
let initializedTheme: string | undefined;
let sequence = 0;

function resolvedTheme(): "dark" | "default" {
  if (typeof document === "undefined") return "default";
  const explicit = document.documentElement.getAttribute(THEME_ATTRIBUTE);
  if (explicit === "dark") return "dark";
  if (explicit === "light") return "default";
  return typeof matchMedia === "function" &&
    matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "default";
}

async function loadMermaid(): Promise<MermaidApi> {
  if (!mermaidModule) {
    mermaidModule = import("mermaid").then((module) => {
      const candidate = module as unknown as {
        default?: MermaidApi;
      } & MermaidApi;
      return candidate.default ?? candidate;
    });
  }
  return mermaidModule;
}

/**
 * @description Derives a human-readable label for a Mermaid diagram from its
 * first non-comment declaration line.
 * @param {string} source - the raw Mermaid source.
 * @returns {string} the diagram kind label, or a generic fallback.
 * @category Components
 */
function diagramLabel(source: string): string {
  const line = source
    .split("\n")
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0 && !entry.startsWith("%%"));
  if (!line) return "Mermaid diagram";
  const head = line.toLowerCase();
  if (/^sequencediagram\b/.test(head)) return "Sequence diagram";
  if (/^(flowchart|graph)\b/.test(head)) return "Flowchart";
  if (/^classdiagram\b/.test(head)) return "Class diagram";
  if (/^statediagram/.test(head)) return "State diagram";
  if (/^erdiagram\b/.test(head)) return "Entity relationship diagram";
  if (/^gantt\b/.test(head)) return "Gantt chart";
  if (/^pie\b/.test(head)) return "Pie chart";
  if (/^journey\b/.test(head)) return "User journey diagram";
  if (/^gitgraph\b/.test(head)) return "Git graph";
  if (/^mindmap\b/.test(head)) return "Mind map";
  if (/^timeline\b/.test(head)) return "Timeline";
  if (/^quadrantchart\b/.test(head)) return "Quadrant chart";
  if (/^xychart/.test(head)) return "XY chart";
  if (/^requirementdiagram\b/.test(head)) return "Requirement diagram";
  if (/^c4/.test(head)) return "C4 architecture diagram";
  return "Diagram";
}

/**
 * @description Adds accessibility and UI affordances to a rendered Mermaid
 * block: labels the SVG as an image, injects a toolbar with a full-screen
 * button, and appends a collapsible "Diagram text" fallback.
 * @param {HTMLElement} target - the rendered Mermaid block.
 * @param {string} source - the raw Mermaid source used for the label and text.
 * @category Components
 */
function decorateDiagram(target: HTMLElement, source: string): void {
  const label = diagramLabel(source);
  const svg = target.querySelector("svg");
  if (svg) {
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label);
    svg.removeAttribute("focusable");
  }
  let toolbar = target.querySelector<HTMLElement>(".docs-mermaid-toolbar");
  if (!toolbar) {
    toolbar = document.createElement("div");
    toolbar.className = "docs-mermaid-toolbar";
    const labelEl = document.createElement("span");
    labelEl.className = "docs-mermaid-label";
    labelEl.textContent = label;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "docs-mermaid-fullscreen";
    button.textContent = "Full screen";
    button.addEventListener("click", () => {
      const figure = button.closest("figure");
      if (!figure) return;
      if (document.fullscreenElement) void document.exitFullscreen();
      else void figure.requestFullscreen?.();
    });
    toolbar.append(labelEl, button);
    target.prepend(toolbar);
  }
  let text = target.querySelector<HTMLDetailsElement>(".docs-mermaid-text");
  if (!text) {
    text = document.createElement("details");
    text.className = "docs-mermaid-text";
    const summary = document.createElement("summary");
    summary.textContent = "Diagram text";
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = source;
    pre.append(code);
    text.append(summary, pre);
    target.append(text);
  } else {
    const code = text.querySelector("code");
    if (code) code.textContent = source;
  }
}

/**
 * @description Hydrates fenced Mermaid blocks in rendered documentation prose.
 * @summary Scans the host subtree for `pre.docs-mermaid` blocks emitted by
 * {@link renderMarkdown}, lazily imports the `mermaid` runtime, and replaces
 * each block with the rendered SVG. The directive observes content mutations
 * so routed pages and streamed prose are hydrated without a page reload, and
 * observes the `data-theme` attribute so diagrams are re-rendered when the
 * documentation theme changes. Each rendered diagram is annotated with an
 * accessible kind label, a toolbar with a full-screen control, and a collapsible
 * "Diagram text" fallback. Rendering runs outside Angular's zone, keeps strict
 * Mermaid security, and leaves the original code block with a readable error
 * state when a diagram is invalid.
 * @directive DocsMermaidDirective
 * @example
 * <main docsMermaid>...</main>
 * @category Directives
 */
@Directive({
  selector: "[docsMermaid]",
  standalone: true,
})
export class DocsMermaidDirective implements AfterViewChecked, OnDestroy {
  private readonly host: HTMLElement;
  private readonly observer?: MutationObserver;
  private readonly themeObserver?: MutationObserver;
  private scheduled = false;
  private destroyed = false;

  constructor(
    host: ElementRef<HTMLElement>,
    private readonly zone: NgZone
  ) {
    this.host = host.nativeElement;
    if (typeof window === "undefined" || typeof document === "undefined") return;
    this.observer = new MutationObserver(() => this.schedule());
    this.observer.observe(this.host, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    this.themeObserver = new MutationObserver(() => this.schedule());
    this.themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [THEME_ATTRIBUTE],
    });
  }

  ngAfterViewChecked(): void {
    this.schedule();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.observer?.disconnect();
    this.themeObserver?.disconnect();
  }

  private schedule(): void {
    if (this.destroyed || this.scheduled) return;
    this.scheduled = true;
    this.zone.runOutsideAngular(() => {
      setTimeout(() => {
        this.scheduled = false;
        void this.render();
      }, 0);
    });
  }

  private async render(): Promise<void> {
    if (this.destroyed || typeof window === "undefined") return;
    const nodes = Array.from(
      this.host.querySelectorAll<HTMLElement>(
        `${MERMAID_BLOCK}, ${MERMAID_FIGURE}`
      )
    );
    if (!nodes.length) return;

    const theme = resolvedTheme();
    const mermaid = await loadMermaid();
    if (this.destroyed) return;

    if (initializedTheme !== theme) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        suppressErrorRendering: true,
        theme,
        fontFamily: "inherit",
      });
      initializedTheme = theme;
    }

    for (const node of nodes) {
      if (this.destroyed) return;
      const figure = node.tagName.toLowerCase() === "figure";
      const source = figure
        ? node.dataset["mermaidSource"] ?? ""
        : node.querySelector("code")?.textContent ?? "";
      if (!source.trim()) continue;
      if (
        figure &&
        node.dataset["mermaidRendered"] === "true" &&
        node.dataset["mermaidTheme"] === theme
      ) {
        continue;
      }

      try {
        const result = await mermaid.render(`docs-mermaid-${++sequence}`, source);
        if (this.destroyed) return;
        const target = figure ? node : document.createElement("figure");
        if (!figure) {
          target.className = `docs-mermaid ${RENDERED_CLASS}`;
          target.setAttribute("data-mermaid", "true");
          node.replaceWith(target);
        }
        target.innerHTML = result.svg;
        target.dataset["mermaidSource"] = source;
        target.dataset["mermaidTheme"] = theme;
        target.dataset["mermaidRendered"] = "true";
        target.removeAttribute("data-mermaid-state");
        target.classList.remove("docs-mermaid-error");
        decorateDiagram(target, source);
        result.bindFunctions?.(target);
      } catch (error) {
        if (figure) {
          // Keep the last good diagram if only a theme re-render failed.
          node.dataset["mermaidTheme"] = theme;
          node.dataset["mermaidRendered"] = "stale";
          continue;
        }
        node.classList.add("docs-mermaid-error");
        node.setAttribute("data-mermaid-state", "error");
        node.setAttribute(
          "title",
          error instanceof Error ? error.message : String(error)
        );
        if (
          !node.nextElementSibling?.classList.contains("docs-mermaid-error-message")
        ) {
          const message = document.createElement("p");
          message.className = "docs-mermaid-error-message";
          message.setAttribute("role", "alert");
          message.textContent =
            "Mermaid diagram could not be rendered; the source is shown above.";
          node.after(message);
        }
      }
    }
  }
}
