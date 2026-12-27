/**
 * @description Stylesheet source used as the generated Angular application's `src/styles.css`.
 * @summary Imports the Ionic core stylesheets and defines the Docaf theme contract: primitive,
 * semantic, and component CSS custom properties for the shipped `light`, `dark`, `solar`, and
 * `contrast` themes, the docs shell/table/code/preview layout styles, responsive rules, and
 * reduced-motion handling. Written verbatim by {@link writeProjectFiles}.
 * @const ANGULAR_STYLESHEET
 * @category Build
 * @memberOf module:docaf.build
 */
export const ANGULAR_STYLESHEET = `@import "@ionic/angular/css/core.css";
@import "@ionic/angular/css/normalize.css";
@import "@ionic/angular/css/structure.css";
@import "@ionic/angular/css/typography.css";
@import "@ionic/angular/css/display.css";

:root {
  color-scheme: light dark;
  --docs-border: #d7dbe0;
  --docs-muted: #5f6b7a;
  --docs-accent: #1f5fbf;
  --docs-surface: #f7f8fa;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
}

html,
body {
  position: static;
  overflow: visible;
  height: auto;
}

body {
  margin: 0;
  line-height: 1.55;
  color: var(--docs-text, #16202b);
  background: var(--docs-bg, #ffffff);
}

a {
  color: var(--docs-accent);
}

docs-root,
docs-page-host,
.dcf-layout-container {
  display: block;
  width: 100%;
}

.dcf-layout-row {
  display: flex;
  flex-wrap: wrap;
  width: 100%;
  gap: 1.5rem;
}

.dcf-grid {
  display: grid;
  gap: 1.5rem;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.dcf-grid-col {
  min-width: 0;
}

.dcf-layout-row:has(.docs-nav):has(.docs-toc) {
  grid-template-columns: minmax(10rem, 14rem) minmax(0, 1fr) minmax(10rem, 14rem);
  align-items: start;
  padding: 0 1.5rem;
}

.dcf-layout-row:has(.docs-nav):not(:has(.docs-toc)) {
  grid-template-columns: minmax(10rem, 14rem) minmax(0, 1fr);
  align-items: start;
  padding: 0 1.5rem;
}

.dcf-layout-row:has(.docs-nav):not(:has(.docs-toc)) > .dcf-grid-col:nth-child(3) {
  display: none;
}

.dcf-layout-row:has(.docs-brand),
.dcf-layout-row.docs-footer {
  padding: 0.75rem 1.5rem;
}

@media (max-width: 900px) {
  .dcf-layout-row:has(.docs-nav),
  .dcf-layout-row:has(.docs-nav):has(.docs-toc) {
    grid-template-columns: minmax(0, 1fr);
    padding: 0 1rem;
  }

  .dcf-layout-row:has(.docs-nav) > .dcf-grid-col {
    grid-column: 1 / -1;
  }
}

.dcf-grid-col[class*="dcf-child-1-1"] {
  grid-column: 1 / -1;
}

.dcf-grid-col[class*="dcf-child-1-2"] {
  grid-column: span 1;
}

.dcf-grid-col[class*="dcf-child-2-2"] {
  grid-column: span 1;
}

.dcf-grid-col[class*="dcf-child-1-3"] {
  grid-column: span 1;
}

.dcf-grid-col[class*="dcf-child-2-3"] {
  grid-column: span 1;
}

.dcf-grid-col[class*="dcf-child-3-3"] {
  grid-column: span 1;
}

.dcf-width-1-1 {
  width: 100%;
}

.docs-brand {
  font-weight: 700;
  font-size: 1.15rem;
  text-decoration: none;
}

.docs-heading {
  margin: 0.4em 0;
  line-height: 1.2;
}

.docs-nav,
.docs-toc,
.docs-related,
.docs-member-list,
.docs-search-results,
.docs-examples {
  list-style: none;
  margin: 0;
  padding: 0;
}

.docs-nav-nested {
  padding-inline-start: 1rem;
}

.docs-nav-item,
.docs-related li {
  margin: 0.25rem 0;
}

.docs-nav-group {
  font-weight: 600;
  color: var(--docs-muted);
}

.docs-toc a,
.docs-breadcrumbs a {
  text-decoration: none;
}

.docs-breadcrumb-separator {
  margin: 0 0.4rem;
  color: var(--docs-muted);
}

.docs-section {
  margin: 2rem 0;
}

.docs-code,
.docs-markdown {
  overflow: auto;
  padding: 0.85rem;
  border-radius: 6px;
  background: var(--docs-surface);
  border: 1px solid var(--docs-border);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.86rem;
  white-space: pre-wrap;
}

.docs-member {
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--docs-border);
}

.docs-member-name {
  font-weight: 600;
}

.docs-member-signature {
  margin-inline-start: 0.4rem;
  color: var(--docs-muted);
}

.docs-member-kind,
.docs-search-kind,
.docs-preview-framework {
  margin-inline-start: 0.4rem;
  color: var(--docs-muted);
  font-size: 0.82rem;
  text-transform: uppercase;
}

.docs-member-description,
.docs-search-summary {
  margin: 0.3rem 0 0;
  color: var(--docs-muted);
}

.docs-search {
  margin: 0 0 1rem;
}

.docs-search-input {
  width: 100%;
  max-width: 32rem;
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--docs-border);
  border-radius: 6px;
}

.docs-search-results {
  margin-top: 0.5rem;
}

.docs-search-results li {
  margin: 0.3rem 0;
}

.docs-preview {
  border: 1px solid var(--docs-border);
  border-radius: 8px;
  padding: 1rem;
  margin: 1.5rem 0;
  background: var(--docs-surface);
}

.docs-preview-controls {
  display: grid;
  gap: 0.75rem;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  margin: 1rem 0;
}

.docs-preview-control {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.9rem;
}

.docs-preview-control input[type="text"],
.docs-preview-control input[type="number"] {
  padding: 0.4rem 0.5rem;
  border: 1px solid var(--docs-border);
  border-radius: 4px;
}

.docs-preview-stage {
  background: var(--docs-preview-stage-bg);
  border: 1px dashed var(--docs-border);
  border-radius: 6px;
  padding: 1rem;
}

.docs-synthetic-preview {
  border: 1px solid var(--docs-border);
  border-radius: 6px;
  padding: 0.75rem;
  background: var(--docs-bg);
}

.docs-synthetic-title {
  font-weight: 700;
  margin: 0 0 0.5rem;
}

.docs-synthetic-property span {
  font-weight: 600;
  margin-inline-end: 0.35rem;
}

.docs-synthetic-note,
.docs-preview-fallback {
  color: var(--docs-muted);
  font-size: 0.85rem;
}

.docs-table {
  border-collapse: collapse;
  width: 100%;
}

.docs-table th,
.docs-table td {
  border: 1px solid var(--docs-border);
  padding: 0.4rem 0.55rem;
  text-align: start;
  vertical-align: top;
}

.docs-page-error,
.docs-page-loading {
  max-width: 60rem;
  margin: 2rem auto;
  padding: 0 1.5rem;
}

@media (max-width: 900px) {
  .dcf-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .dcf-grid-col[class*="dcf-child-"] {
    grid-column: 1 / -1;
  }
}

/* ------------------------------------------------------------------------
 * Minimalist design system (FE-1). Extends the legacy --docs-* tokens with a
 * light/dark palette, a type scale, a spacing scale, radii, and one focus
 * ring. Everything below is additive; the earlier rules stay as a fallback so
 * existing markup keeps rendering even if a token is unavailable.
 * --------------------------------------------------------------------- */
:root {
  color-scheme: light dark;
  --docs-bg: #ffffff;
  --docs-bg-elevated: rgba(255, 255, 255, 0.86);
  --docs-surface: #f6f7f9;
  --docs-surface-strong: #eef1f5;
  --docs-border: #e3e6eb;
  --docs-border-strong: #cbd2db;
  --docs-text: #1b232d;
  --docs-text-strong: #0c1219;
  --docs-muted: #5c6775;
  --docs-accent: #1f5fbf;
  --docs-accent-contrast: #ffffff;
  --docs-accent-soft: #e9f0ff;
  --docs-danger: #b42318;
  --docs-code-bg: #0f1722;
  --docs-code-toolbar: #172131;
  --docs-code-toolbar-text: #b9c6d6;
  --docs-code-text: #dbe6f3;
  --docs-code-border: #26344a;
  --docs-code-control-border: #33465e;
  --docs-code-control-text: #d7e4f5;
  --docs-code-control-border-hover: #6f8fb5;
  --docs-code-gutter-text: #5d6f86;
  --docs-code-gutter-border: #26344a;
  --docs-code-gutter-bg: #0c131d;
  --docs-code-keyword: #7db1ff;
  --docs-code-string: #9ee6a8;
  --docs-code-number: #f2c07b;
  --docs-code-comment: #7c8ea4;
  --docs-code-type: #e6b7ff;
  --docs-code-function: #ffd479;
  --docs-preview-stage-bg: #ffffff;
  --docs-radius-sm: 4px;
  --docs-radius: 6px;
  --docs-radius-lg: 10px;
  --docs-space-1: 0.25rem;
  --docs-space-2: 0.5rem;
  --docs-space-3: 0.75rem;
  --docs-space-4: 1rem;
  --docs-space-5: 1.5rem;
  --docs-space-6: 2rem;
  --docs-space-7: 3rem;
  --docs-font-body: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --docs-font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  --docs-text-xs: 0.75rem;
  --docs-text-sm: 0.8125rem;
  --docs-text-md: 0.9375rem;
  --docs-text-lg: 1.125rem;
  --docs-text-xl: 1.5rem;
  --docs-text-2xl: 2rem;
  --docs-header-height: 3.5rem;
  --docs-content-max: 72ch;
  --docs-motion: 120ms ease;
  --docs-focus-ring: 0 0 0 2px var(--docs-bg), 0 0 0 4px var(--docs-accent);
  --docs-shadow: none;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --docs-bg: #0e1217;
    --docs-bg-elevated: rgba(14, 18, 23, 0.88);
    --docs-surface: #161c24;
    --docs-surface-strong: #1d242e;
    --docs-border: #27303b;
    --docs-border-strong: #3a4655;
    --docs-text: #d7dde5;
    --docs-text-strong: #f2f5f8;
    --docs-muted: #98a3b1;
    --docs-accent: #7aa2f7;
    --docs-accent-contrast: #0b1017;
    --docs-accent-soft: #182538;
    --docs-danger: #ff8f84;
  }
}

:root[data-theme="dark"] {
  color-scheme: dark;
  --docs-bg: #0e1217;
  --docs-bg-elevated: rgba(14, 18, 23, 0.88);
  --docs-surface: #161c24;
  --docs-surface-strong: #1d242e;
  --docs-border: #27303b;
  --docs-border-strong: #3a4655;
  --docs-text: #d7dde5;
  --docs-text-strong: #f2f5f8;
  --docs-muted: #98a3b1;
  --docs-accent: #7aa2f7;
  --docs-accent-contrast: #0b1017;
  --docs-accent-soft: #182538;
  --docs-danger: #ff8f84;
}

:root[data-theme="light"] {
  color-scheme: light;
}

/* Tier 1: primitives. Stable, theme-agnostic values. */
:root {
  --docaf-color-blue-600: #1f5fbf;
  --docaf-color-blue-400: #7aa2f7;
  --docaf-color-slate-950: #0e1217;
  --docaf-color-slate-50: #f6f7f9;
  --docaf-color-amber-100: #fff3d6;
  --docaf-color-amber-700: #8a5a00;
  --docaf-color-black: #000000;
  --docaf-color-white: #ffffff;
  --docaf-space-1: 0.25rem;
  --docaf-space-2: 0.5rem;
  --docaf-space-4: 1rem;
  --docaf-space-6: 2rem;
  --docaf-radius-1: 4px;
  --docaf-radius-2: 6px;
  --docaf-radius-3: 10px;
}
/* Tier 2 + 3: semantic/component tokens supplied by each shipped theme. */
:root[data-theme="solar"] {
  color-scheme: light;
  --docs-bg: #fffaf1;
  --docs-bg-elevated: rgba(255, 250, 241, 0.9);
  --docs-surface: #fdf1dc;
  --docs-surface-strong: #f8e6c6;
  --docs-border: #e7d4b4;
  --docs-border-strong: #cfae79;
  --docs-text: #3a2c1a;
  --docs-text-strong: #221506;
  --docs-muted: #7b6647;
  --docs-accent: #a25400;
  --docs-accent-contrast: #ffffff;
  --docs-accent-soft: #ffe6bf;
  --docs-danger: #a3241b;
}
:root[data-theme="contrast"] {
  color-scheme: dark;
  --docs-bg: #000000;
  --docs-bg-elevated: #000000;
  --docs-surface: #0a0a0a;
  --docs-surface-strong: #161616;
  --docs-border: #ffffff;
  --docs-border-strong: #ffffff;
  --docs-text: #ffffff;
  --docs-text-strong: #ffffff;
  --docs-muted: #e6e6e6;
  --docs-accent: #ffe14d;
  --docs-accent-contrast: #000000;
  --docs-accent-soft: #2a2400;
  --docs-danger: #ff6b6b;
}

html {
  -webkit-text-size-adjust: 100%;
  scroll-behavior: smooth;
}

body {
  margin: 0;
  font-family: var(--docs-font-body);
  font-size: 1rem;
  line-height: 1.6;
  color: var(--docs-text);
  background: var(--docs-bg);
}

a {
  color: var(--docs-accent);
  text-underline-offset: 2px;
}

a:hover {
  text-decoration-thickness: 2px;
}

code,
pre,
kbd,
samp {
  font-family: var(--docs-font-mono);
}

:focus-visible {
  outline: none;
  box-shadow: var(--docs-focus-ring);
  border-radius: var(--docs-radius-sm);
}

.docs-skip-link {
  position: fixed;
  left: -999px;
  top: 0;
  z-index: 200;
  padding: 0.55rem 0.85rem;
  border-radius: 0 var(--docs-radius) var(--docs-radius) 0;
  background: var(--docs-bg);
  color: var(--docs-text-strong);
  border: 1px solid var(--docs-border);
}

.docs-skip-link:focus {
  left: 0;
  top: 0;
}

.docs-site-header {
  position: sticky;
  top: 0;
  z-index: 50;
  background: var(--docs-bg-elevated);
  backdrop-filter: blur(10px) saturate(1.4);
  border-bottom: 1px solid var(--docs-border);
}

.docs-site-header-inner {
  min-height: var(--docs-header-height);
  padding: 0.35rem 1.5rem;
}

.docs-site-footer {
  border-top: 1px solid var(--docs-border);
  color: var(--docs-muted);
  background: var(--docs-surface);
}

.docs-body-layout {
  padding-top: 1.75rem;
}

.docs-body-main {
  max-width: var(--docs-content-max);
}

.docs-prose,
.docs-tutorial {
  color: var(--docs-text);
}

.docs-section-title,
.docs-member-group-title,
.docs-parameters-title,
.docs-returns-title,
.docs-related-title,
.docs-source-title {
  color: var(--docs-text-strong);
}

.docs-prose code,
.docs-tutorial code {
  background: var(--docs-surface);
  border: 1px solid var(--docs-border);
  border-radius: var(--docs-radius-sm);
}

.docs-table {
  border-collapse: collapse;
  width: 100%;
  font-size: var(--docs-text-sm);
}

.docs-table thead th {
  position: sticky;
  top: 0;
  background: var(--docs-surface);
  color: var(--docs-muted);
  font-size: var(--docs-text-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  border-bottom: 1px solid var(--docs-border-strong);
}

.docs-table th,
.docs-table td {
  border: 0;
  border-bottom: 1px solid var(--docs-border);
  padding: 0.5rem 0.65rem;
  text-align: start;
  vertical-align: top;
}

.docs-table tbody tr:last-child td {
  border-bottom: 0;
}

.docs-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--docs-border);
  border-radius: var(--docs-radius);
}

.docs-heading {
  color: var(--docs-text-strong);
  scroll-margin-top: calc(var(--docs-header-height) + 0.75rem);
}

.docs-mermaid {
  margin: 1.25rem 0;
  padding: 1rem;
  overflow-x: auto;
  text-align: center;
  background: var(--docs-bg);
  border: 1px solid var(--docs-border);
  border-radius: var(--docs-radius);
}

.docs-mermaid svg {
  max-width: 100%;
  height: auto;
}

pre.docs-mermaid {
  margin: 1.25rem 0;
}

pre.docs-mermaid code {
  white-space: pre;
}

pre.docs-mermaid[data-mermaid-state="error"] {
  border-color: var(--docs-danger);
}

.docs-mermaid-error-message {
  color: var(--docs-danger);
  font-size: var(--docs-text-sm);
}

.docs-search-input,
.docs-preview-control input[type="text"],
.docs-preview-control input[type="number"] {
  background: var(--docs-bg);
  color: var(--docs-text);
  border: 1px solid var(--docs-border-strong);
  border-radius: var(--docs-radius);
}

.docs-search-input::placeholder {
  color: var(--docs-muted);
}

.docs-badge {
  background: var(--docs-accent-soft);
  color: var(--docs-accent);
}

.docs-prose a,
.docs-tutorial a,
.docs-member-description a,
.docs-search-summary a {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.docs-page-error {
  color: var(--docs-danger);
}

@media (max-width: 1000px) {
  .docs-site-header-inner {
    padding: 0.35rem 1rem;
  }
  .docs-body-layout,
  .docs-body-no-toc {
    padding-left: 1rem;
    padding-right: 1rem;
  }
}

.docs-symbol-title,
.docs-home-title,
.docs-heading {
  overflow-wrap: break-word;
  word-break: normal;
}

.docs-table-wrap {
  position: relative;
  overflow-x: auto;
  border: 1px solid var(--docs-border);
  border-radius: var(--docs-radius);
  background:
    linear-gradient(to right, var(--docs-bg) 30%, rgba(0, 0, 0, 0)) left center / 2.5rem 100% no-repeat,
    linear-gradient(to left, var(--docs-bg) 30%, rgba(0, 0, 0, 0)) right center / 2.5rem 100% no-repeat;
  background-attachment: local, local;
  scrollbar-width: thin;
}
.docs-table-wrap::after {
  content: "Swipe to see more →";
  display: block;
  padding: 0.35rem 0.6rem 0;
  color: var(--docs-muted);
  font-size: var(--docs-text-xs);
}
@media (min-width: 901px) {
  .docs-table-wrap::after {
    content: none;
  }
}

.docs-mermaid {
  overflow-x: auto;
  overflow-y: hidden;
}
.docs-mermaid-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.5rem;
  color: var(--docs-muted);
  font-size: var(--docs-text-xs);
}
.docs-mermaid-label {
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.docs-mermaid-fullscreen {
  padding: 0.2rem 0.55rem;
  border: 1px solid var(--docs-border-strong);
  border-radius: var(--docs-radius);
  background: var(--docs-bg);
  color: var(--docs-text);
  font: inherit;
  font-size: var(--docs-text-xs);
  cursor: pointer;
}
.docs-mermaid-text {
  margin-top: 0.5rem;
  text-align: start;
  color: var(--docs-muted);
  font-size: var(--docs-text-sm);
}
.docs-mermaid-text summary {
  cursor: pointer;
}
.docs-mermaid-text pre {
  overflow-x: auto;
  padding: 0.6rem;
  background: var(--docs-surface);
  border-radius: var(--docs-radius);
}
.docs-mermaid:fullscreen {
  background: var(--docs-bg);
  padding: 1.5rem;
  overflow: auto;
}
.docs-mermaid:fullscreen svg {
  max-width: none;
  min-width: min(100%, 60rem);
}

@media (max-width: 640px) {
  .docs-page h1,
  .docs-home-title {
    font-size: clamp(1.75rem, 7vw, 2rem);
  }
  .docs-mermaid svg {
    min-width: 680px;
    max-width: none;
    height: auto;
  }
  .docs-mermaid {
    padding: 0.75rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  html {
    scroll-behavior: auto;
  }
  *,
  *::before,
  *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}
`;
