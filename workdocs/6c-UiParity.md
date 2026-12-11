### UI and Feature Parity

This guide compares the rendered documentation UI with
[BetterDocs](https://github.com/SoftwareBrothers/better-docs) 2.7.3. It is the visual companion
to the tag and configuration matrix in the
[BetterDocs compatibility guide](./workdocs/6a-BetterDocsCompatibility.md).

UI parity here does **not** mean pixel equality. BetterDocs is a Bulma-based JSDoc HTML theme;
docaf is a standalone Angular application. The requirement is that every documentation job the
BetterDocs UI performs has a docaf equivalent, and that docaf stays deliberately more minimal:
fewer chrome elements, fewer colors, no framework-specific decoration, and a layout that puts
the content first.

#### How this was validated

The comparison is based on four checks, not on the marketing screenshots alone:

1. **Upstream UI inventory.** The BetterDocs 2.7.3 `tmpl/` templates, `static/styles/`, and
   `scripts/side-nav.js` were inspected at the pinned port commit in
   [PORTING.md](./PORTING.md). Every template region and interactive script has a row below.
2. **Component inventory.** The docaf Angular renderer component set under
   `src/for-angular/components/` was mapped to those regions. Every semantic block rendered by
   `AngularDocsRendererAdapter` is owned by a dedicated component.
3. **Rendered-site review.** `docs/` (this repository, built by docaf itself) was opened at
   desktop (1440x1000) and narrow (390x844) widths and compared with the BetterDocs 2.7.3
   screenshots in its own README.
4. **Automated UI gates.** `npm run test:e2e` checks, against the generated static app:
   horizontal overflow at 390x844, keyboard focus and focus-visible styling, search filtering
   and navigation, anchored member scrolling, source rendering, Storybook iframe behavior, the
   `file://` path, and serious/critical axe accessibility violations. The UI rows marked
   "proven" below are exercised by that suite.

Reproduce the visual review with:

```bash
npm run docs                       # build the self-hosted site into docs/
python3 -m http.server 8080 -d docs # serve it, or open docs/index.html directly
npm run test:e2e                   # UI regression gates (Playwright + axe)
```

The docaf screenshots below were captured from the self-hosted `docs/` build at 1440x1000.
The BetterDocs reference screenshots are
[`readme/class.png`](https://github.com/SoftwareBrothers/better-docs/blob/master/readme/class.png)
and
[`readme/component.png`](https://github.com/SoftwareBrothers/better-docs/blob/master/readme/component.png)
in the upstream repository.

![docaf home page](./workdocs/assets/docaf-ui-home.png)

![docaf class page with breadcrumbs, sections and on-page TOC](./workdocs/assets/docaf-ui-class.png)

![docaf component page with typed preview controls](./workdocs/assets/docaf-ui-component.png)

![docaf home page in dark theme](./workdocs/assets/docaf-ui-dark.png)

#### UI parity matrix

States use **B** (docaf is better), **P** (parity), **D** (deliberate difference), and **G**
(not implemented). "Better" means the docaf UI is more capable, clearer, or more minimal for
the same job.

| UI job | BetterDocs 2.7.3 | docaf today | State | Where in docaf |
| --- | --- | --- | --- | --- |
| Global shell | Bulma top navbar, fixed sidebar, scrolling content column | CSS-grid three-zone shell: sticky header, sidebar drawer, article, optional TOC | B | `docs-site-layout`, `docs-body-layout` |
| Brand and title | Logo link plus project name | Brand mark/logo, project name, version badge, generated `--logo`/`--title` | B | `docs-brand`, `docs-header` |
| Header navigation | Documentation link, tutorial dropdown, user links, optional buttons | Project nav links (`--nav-link`), search and theme actions; external links use `rel="noopener noreferrer"` | P | `docs-header`, `docs-brand` |
| Search | Optional search input in the sidebar; basic result list | Always-on search, `/` focus shortcut, keyboard result navigation, kind badges, summaries, empty and capped-result states | B | `docs-search` |
| Sidebar navigation | Category groups and links; hamburger drawer below the desktop breakpoint | Category tree with `role="tree"`, nested groups, active route, mobile drawer and scrim, skip link support | B | `docs-sidebar`, `docs-nav-tree`, `docs-navigation` |
| Breadcrumbs | Not rendered as a dedicated block | Breadcrumb trail with page/kind context | B | `docs-breadcrumbs` |
| Page header | `<p>` subtitle and `<h1>` title | Kind badge, title, category, summary, optional version/extras | B | `docs-symbol` |
| Section headings | JSDoc-generated `<h2>`/`<h3>` blocks | Typed section model with stable anchors (`description`, `signature`, `parameters`, `returns`, `examples`, `source`, members) | B | `docs-sections`, `docs-signature` |
| Table of contents | Right side-nav populated from member names only, by `side-nav.js` | Real on-page TOC built from page sections and nested headings; hidden when empty | B | `docs-toc`, `docs-page-base` |
| Member tables | Nested `<h4>` blocks and definition-style lists | Responsive tables grouped by member kind, with counts, kind/access badges, signatures and descriptions; scrollable region labels | B | `docs-members` |
| Parameters and returns | Definition lists inside each method | Dedicated, labelled tables with type, default, optional/rest markers, return role, nullable and element types | B | `docs-parameters`, `docs-returns` |
| Code samples | `prettyprint` block, no copy control | Syntax-highlighted code with language label, line numbers, copy-to-clipboard, and a labelled scroll region | B | `docs-code` |
| Examples | `<caption>` plus code or a React/Vue preview | Caption plus highlighted code; native Angular preview and Storybook preview are separate blocks | D | `docs-examples`, `docs-preview`, `docs-storybook` |
| Mermaid diagrams | `jsdoc-mermaid` renders `@mermaid` tags in the page | `@mermaid` tags become a Diagrams section; fenced blocks also render through the bundled, lazy Mermaid runtime, with accessible SVG, strict security, theme-aware re-render, and a source-plus-error fallback | B | `DocsMermaidDirective`, `renderMarkdown`, `PageBuilder` |
| Native component preview | React/Vue iframe with "Modify Example Code" live editor | Angular component rendered in place, typed input controls, output event log, loading/error/fallback states | D | `docs-preview` |
| Storybook preview | Not a BetterDocs feature | Sandboxed, lazy iframe with expand/collapse, open-in-Storybook link, origin allowlist, and readable missing-URL state | B | `docs-storybook` |
| Component metadata | React `PropTypes` table | Angular selector, inputs table (alias/required/default/type), outputs list with payload types | B | `docs-component` |
| Source pages | `source.tmpl` plain source block | Source page with file path, repository link, language label and line numbers | B | `docs-source`, `docs-source-page` |
| Tutorials | Dedicated tutorial sidebar and template | `--tutorials` files/directories become tutorial pages, a navigation group, and search entries; Markdown rendering and parent/child support | P | `docs-tutorial`, `docs-tutorial-page`, `TutorialBuilder`, `resolveTutorialDefinitions` |
| Related symbols | Ancestor/see links scattered in content | Dedicated Related block | B | `docs-related` |
| Footer | JSDoc/BetterDocs generator credit and optional date | Minimal footer with project/version plus a randomly selected repository or decaf slogan; no generator credit | B | `docs-footer`, `build/slogans` |
| Theme | Light only | Four themes (`light`, `dark`, `solar`, high-contrast), persisted preference, `prefers-color-scheme` and reduced-motion support | B | `docs-header`, `styles.css` |
| Accessibility | Basic Bulma markup, burger button, no skip link | Skip link, landmarks, labelled regions, keyboard-operable drawer/search, `aria-current`, focus-visible rings, axe gate | B | `docs-site-layout` and all components |
| Responsive layout | Fixed sidebar plus hamburger at narrow widths | Drawer with scrim at narrow widths; article and tables stay inside the viewport | B | `docs-body-layout`, `docs-members` |
| Home page | README/Mainpage content | Generated explore layout: hero, grouped API tables and navigation | D | `docs-home-page` |
| 404/unknown route | Static host 404 | Runtime page resolution with readable empty/unknown states | B | `DocsPageService`, page hosts |
| `file://` direct open | Not supported by the JSDoc theme | Supported: relative assets, hash routing, data-script snapshot and i18n | B | Angular target, `file-protocol-shim.js` |

#### Where docaf is intentionally different

These are not gaps hidden behind a parity claim; they are design decisions:

- **Angular instead of React/Vue previews.** The preview renders the real standalone Angular
  component. React `propTypes`, Vue `props`, `component.wrapper`, and `component.entry` are
  React bundler concepts and have no Angular counterpart.
- **No "Modify Example Code" editor.** BetterDocs edits a transpiled example in an iframe.
  docaf edits typed component inputs instead, so the preview always runs the real component.
  Composed examples use an `@story` story.
- **No generated theme credit.** The footer is a content slot, so `hideGenerator` is implicit.
- **CSS is part of the renderer.** BetterDocs exposes a Sass theme to restyle; docaf ships one
  design-token stylesheet. Override it with `--css ./theme.css`: the file is linked after the
  built-in stylesheet and can change any `--docs-*` token or component selector.
- **Markdown and Mermaid.** docaf renders Markdown natively. A Mermaid fence is rendered by the
  bundled, lazily loaded Mermaid runtime, with theme-aware SVG output and a source-plus-error
  fallback. BetterDocs uses the separate `jsdoc-mermaid` plugin for the same job.
- **Tutorials are data records.** The publisher models tutorials; the CLI loads them from
  Markdown/JSON files or directories with `--tutorials`, and the programmatic API can supply
  the same definitions directly. Both paths produce the same pages, navigation group, and
  search entries.

#### Minimalism rules

The UI review uses these rules to decide whether a row is "better" rather than merely
"different":

1. **One accent color.** Links, focus, and active navigation share one accent; everything else
   is surface, border, text, or muted text.
2. **No decorative card chrome.** Dividers and spacing separate sections; borders are reserved
   for tables, code blocks, and interactive controls.
3. **Content first.** The article column is the widest zone; the sidebar and TOC are supporting
   navigation and collapse or disappear when empty.
4. **No framework skin.** The rendered site does not depend on Bulma, Ionic page chrome, or a
   JSDoc stylesheet. The Ionic tokens are present because the runtime is Ionic/Angular, but the
   docs layout defines its own tokens.
5. **States are readable.** Loading, error, empty, missing-URL, no-preview, and unknown-route
   states are text-first and never leave a blank frame.
6. **Accessibility is part of the layout.** Keyboard order, focus visibility, labels, reduced
   motion, and viewport containment are verified by `npm run test:e2e`, not left to the theme.

#### Known UI gaps

| Gap | Impact | Workaround |
| --- | --- | --- |
| Live example-code editing (BetterDocs "Modify Example Code") | Cannot edit an `@example` snippet in the browser | Edit types through preview controls, or publish the composition as an `@story` |
| React/Vue previews | Only Angular components are extracted and previewed | Use BetterDocs for React/Vue projects, or document the Angular equivalent |

Everything else in the matrix is implemented in this release and exercised by the rendered
site or the end-to-end UI suite.
