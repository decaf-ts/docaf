### BetterDocs Compatibility Guide

This guide maps the complete BetterDocs instruction set, feature set, and configuration
surface onto `@decaf-ts/docaf`. It is written for projects migrating from
[BetterDocs](https://github.com/SoftwareBrothers/better-docs) and for projects that only need
to know how the port behaves.

docaf is a source-compatible port, not a wrapper. BetterDocs, JSDoc, TAFFY, and the
BetterDocs HTML template are **not installed or executed** at runtime. The tags and comment
shapes are read by docaf's own TypeScript program, and the site is rendered by the Angular
target from a target-independent snapshot. The port record, including the exact upstream
commit and every deliberate change, is in [PORTING.md](./PORTING.md). The rendered UI is
compared region by region in the [UI and feature parity guide](./workdocs/6c-UiParity.md).

#### What "compatibility" means here

- **Information parity** - the same TypeScript declarations, comments, tags, navigation,
  source views, search data, and component metadata are published.
- **Linkage parity** - symbols cross-reference each other, categories produce the same
  sidebar grouping, and search results resolve to the same pages.
- **Functional parity for a TypeScript/Angular project** - React- and Vue-specific preview
  mechanics have Angular equivalents (native component previews and `@story` iframes).
  Where an upstream mechanism is a JavaScript bundler concept with no Angular counterpart,
  this guide says so explicitly instead of inventing one.

Everything documented below is implemented by the current release. Rows that are only
partially covered or intentionally absent are called out in
[Deviations and unsupported rows](#deviations-and-unsupported-rows) and in the
[parity matrix](#betterdocs-parity-matrix).

#### Install and run

BetterDocs is a JSDoc template, so it is selected with `-t` or `jsdoc.json` `opts.template`.
docaf is a cli-module of `@decaf-ts/cli`, invoked as `decaf docs`; the canonical path is
`decaf docs build`. For migration, docaf also ships a JSDoc template shim: pass
`-t ./node_modules/@decaf-ts/docaf/jsdoc`, a CommonJS entry that delegates to `docaf build`.
Because `docaf build` uses the Angular CLI 21 toolchain, that path requires Node.js
`^20.19.0 || ^22.12.0 || >=24.0.0` (the Angular CLI's supported range). The package-root
alias `-t ./node_modules/@decaf-ts/docaf` works on the same range, where `require()` can load
the ESM parcel.

| BetterDocs | docaf equivalent |
| --- | --- |
| `npm install --save-dev better-docs` | `npm install --save-dev @decaf-ts/docaf @decaf-ts/cli` |
| `jsdoc your-file.js -t ./node_modules/better-docs` | `npx jsdoc -c ./jsdoc.json -t ./node_modules/@decaf-ts/docaf/jsdoc` (point `-c` at your JSDoc config; Node >= 20.19 compatibility shim) or `npx decaf docs build --tsconfig ./tsconfig.json --include "src/**/*.ts"` |
| `"script": { "docs": "jsdoc -c jsdoc.json" }` | `"script": { "docs": "decaf docs build" }` |
| `jsdoc.json` `"opts": { "template": "node_modules/better-docs" }` | `"opts": { "template": "./node_modules/@decaf-ts/docaf/jsdoc" }` (Node >= 20.19 compatibility shim) or no template setting for `decaf docs` |
| `jsdoc.json` `source.include` / `includePattern` | `--include` / `--exclude` globs |
| `jsdoc.json` `opts.destination` | `--output` |
| `jsdoc.json` `opts.recurse` | Recursion is built into the `--include` glob (`src/**/*.ts`) |
| `jsdoc.json` `opts.readme` | Not used; the docs home page is generated. `README.md` is a separate repository artifact |
| `jsdoc.json` `opts.encoding` | Sources are always read as UTF-8 |
| `jsdoc.json` `plugins` | The built-in BetterDocs plugin set always runs in a fixed order |
| `jsdoc.json` `tags.allowUnknownTags: ["category"]` (or `true`) | Not needed; docaf reads known tags itself |

The `-t` path is a compatibility shim, not a second implementation. `jsdoc/publish.js` is a
thin CommonJS loader for a TypeScript shim under `src/jsdoc`; `build-scripts` compiles it into
`lib/cjs/jsdoc` at build time. The loader reads the existing config, maps `source`, `opts`,
and `templates["better-docs"]` onto docaf flags, and runs the docaf build. JSDoc's doclets are
ignored. Use `-t ./node_modules/@decaf-ts/docaf/jsdoc` on Node >= 20.19 (the Angular CLI 21
range `^20.19.0 || ^22.12.0 || >=24.0.0`); the package-root alias works on the same range.
`decaf docs build` remains the canonical path.

The core commands are `init`, `snapshot`, and `build` (plus the plugin scaffold/inspection commands `plugin create` and `plugin list` documented in [docaf Extras](./workdocs/6b-DocafExtras.md)):

```bash
npx decaf docs init --tsconfig ./tsconfig.json --include "src/**/*.ts"
npx decaf docs snapshot --tsconfig ./tsconfig.json --include "src/**/*.ts"
npx decaf docs build --tsconfig ./tsconfig.json --include "src/**/*.ts" \
  --output ./docs --base-href ./
```

`init` validates the source selection and creates the snapshot directory. `snapshot` writes
the target-independent snapshot without rendering. `build` takes or reuses a snapshot and
builds the Angular site. The full flag list and diagnostics are in
[CLI.md](./CLI.md) and in the [docaf extras guide](./workdocs/6b-DocafExtras.md).

**Development workflow.** BetterDocs contributors clone the theme, run `gulp`, and set
`DOCS_COMMAND`, `DOCS_OUTPUT`, and `DOCS` for its live-reload watcher. docaf has no gulp task
and no separate theme checkout: the theme is the package. Work from a normal project checkout
and run `npm run readme` then `npm run docs`, or run `decaf docs build` directly. There is no
watcher; re-run the command after editing sources or `workdocs/`.

#### TypeScript support

BetterDocs runs a JSDoc plugin that transpiles `.ts`/`.tsx` to JavaScript, then converts
commented `type` aliases to `@typedef`, commented `interface` declarations to `@interface`,
and documents public, protected, and static class members.

docaf reads TypeScript directly with a single `ts.Program` and `ts.TypeChecker` shared by the
whole build. There is no transpilation step and no generated JavaScript in the middle.

- `type` aliases and interfaces are published as first-class doclets with their members.
- Object, union, intersection, tuple, and index-signature types are expanded into
  properties when the shape can be read.
- Public, protected, static, abstract, readonly, async, and optional members are typed from
  the AST and the TypeScript modifiers; they do not need `@public`, `@static`, or similar
  tags.
- `import("pkg").Type` references are resolved through TypeScript's module resolution in the
  default `native` mode. The historical BetterDocs deletion workaround is available only
  through the programmatic `typeMode: "betterdocs"` / compatibility setting.

The same example from the BetterDocs README:

```ts
/**
 * ActionRequest
 * @memberof Action
 * @alias ActionRequest
 */
export type ActionRequest = {
  /** Parameters passed in a URL. */
  params: {
    /** Id of the current resource. */
    resourceId: string;
    /** Id of the current record. */
    recordId?: string;
    /** Name of the action. */
    action: string;
  };
};
```

docaf publishes `ActionRequest` with `params`, `params.resourceId`, `params.recordId`
(optional), and `params.action` as documented properties. You do not write the generated
`@typedef` / `@property` block that BetterDocs needed.

Interface comments behave the same way:

```ts
/**
 * JSON representation of an action.
 * @see Action
 */
export interface ActionJSON {
  /** Unique action name. */
  name: string;
  /** What the action targets. */
  actionType: "record" | "resource" | Array<"record" | "resource">;
  /** Optional icon. */
  icon?: string;
}
```

Class members are documented from their own comments; private members are excluded unless
`--include-private` is passed:

```ts
/** A documented class. */
class ClassName {
  /** Private member; omitted unless --include-private is set. */
  private name: string;

  /** Protected member; published. */
  protected somethingIsA: number;

  /** Static member; published. */
  static someStaticMember: number;

  /** Undocumented public member; omitted from pages. */
  public notCommentedWontBeInJSDoc: string;

  constructor(color: string) {}
}
```

#### Tags

The tag surface is intentionally small. Declarations are typed from TypeScript syntax, so
`@class`, `@interface`, `@function`, `@typedef`, and `@const` are not required; adding them
only stores redundant tag records.

##### `@category` / `@subcategory`

Same meaning as BetterDocs: `@category` creates a top-level sidebar group and
`@subcategory` nests a group inside it. Names are sorted alphabetically; declaration order
within a group is preserved.

```ts
/**
 * Coordinates extraction and publication.
 * @category Pipeline
 * @subcategory Core
 */
export class DocsPipeline {}
```

The port reads the tags through `CategoryPlugin`; the sidebar is built by
`NavigationBuilder`. `publisher.preserveCategories` and
`publisher.preserveSubcategories` are accepted for programmatic compatibility, but the
current release always preserves both.

##### `@component`

`@component` marks an Angular component for metadata extraction. BetterDocs supports React
`propTypes` and Vue `props`; docaf ships an Angular extractor instead. See
[Component previews](#component-previews) for the example and preview workflow.

```ts
/**
 * Renders a documentation example.
 * @component
 */
@Component({ selector: "docs-example", standalone: true, template: "..." })
export class DocsExampleComponent {
  /** Example text. */
  @Input() text = "hello";

  /** Emitted when the example changes. */
  @Output() changed = new EventEmitter<string>();
}
```

The extractor reads the selector, `standalone` flag, `inputs`/`outputs` (including aliases,
required flags, defaults, and inherited inputs/outputs from base classes), and the template
metadata. React/Vue components are not extracted by the Angular extractor.

BetterDocs requires a global `parcel-bundler` to bundle React/Vue previews. docaf has no
bundler dependency: the Angular target generates a preview registry and imports the real
standalone component (or a synthetic preview component when the class cannot be imported
directly).

##### `@story` (docaf extension)

`@story` is not a BetterDocs tag. It reuses the component-preview pipeline to render a
Storybook story in a sandboxed iframe. It requires an `@component` class.

```ts
/**
 * Documented widget with a hosted Storybook story.
 * @component
 * @example
 * <caption>Widget</caption>
 * <app-widget [label]="'Hello'"></app-widget>
 * @story ./widget.stories.ts
 * @story-export Primary
 */
@Component({ selector: "app-widget", standalone: true, template: "..." })
export class WidgetComponent {}
```

| Tag | Meaning |
| --- | --- |
| `@story <path>` | Story file, resolved relative to the documented source file and confined to the documented source root. Absolute paths and `..` traversal are rejected. |
| `@story-export <name>` | Story export to select; defaults to `Default`. |
| `@story-iframe <https-url>` | Explicit hosted Storybook URL. Must be `https` and its origin must be allowed by `--storybook-allow` or `--storybook-url`. The URL's `id` query value becomes the story id. |

The legacy spellings `@storybook`, `@storybook-export`, and `@storybook-iframe` are accepted as
aliases. New code should use `@story`, `@story-export`, and `@story-iframe`; the flags and
diagnostic codes keep the `storybook` name because they configure/describe the embedded
Storybook product.

Story id resolution prefers the project's `.storybook/story-id-map.json` entry for
`<storyFile>#<export>`; when there is none, it derives
`<kebab(story-file-basename-without-.stories)>--<kebab(export)>`. With no map entry,
`widget.stories.ts` plus `Primary` produces `widget--primary`. The preview record stores
`kind: "storybook"`, `storybookFile`, `storybookExport`, and `iframeUrl`; the preview uid is
`component-preview:<componentUid>:storybook:<storyId>`. A class can carry both a native
`@example` preview and a `@story` preview.

CLI flags:

```bash
decaf docs build --storybook-url https://stories.example.com \
  --storybook-allow https://stories.example.com
```

If neither an explicit `@story-iframe` URL nor `--storybook-url` is set, the preview
renders a readable "Storybook URL is not configured" state. The iframe uses
`sandbox="allow-scripts"` (an opaque origin even for a same-origin Storybook), so framed
content cannot reach `window.parent` or `parent.localStorage`; `referrerpolicy="no-referrer"`
and `loading="lazy"` are also set. It does not allow top navigation or popups. Because the
frame is opaque-origin, the hosting environment must send `Access-Control-Allow-Origin` for
the storybook assets; GitHub Pages does this by default and the bundled self-hosted nginx
config does the same.

##### `@load`

Same purpose as BetterDocs: append the contents of a Markdown file to the declaration's
description. The path is resolved relative to the documented source file.

```ts
/**
 * Adapter configuration.
 * @load ./adapter.md
 */
export interface AdapterConfig {
  /** Number of retries. */
  retries: number;
}
```

The port hardens the upstream behavior: paths must stay under the documented source root,
traversal is rejected (`DOCAF_LOAD_TRAVERSAL`), missing files are build errors
(`DOCAF_LOAD_MISSING`), and contents are cached. The loaded Markdown is rendered by the
docs renderer, including fenced code blocks, tables, and Mermaid fences.

##### `typedef(import(...))`

BetterDocs ships a plugin that deletes one-line `@typedef {import("...")}` comments so JSDoc
does not fail. docaf resolves the import through the shared TypeScript program instead:

```ts
/** @typedef {import("./types").ExportedType} ExportedType */
```

In the default `native` mode an unresolvable specifier is reported as
`DOCAF_IMPORT_TYPE_UNRESOLVED`. The deletion workaround remains available through the
programmatic `typeMode: "betterdocs"` compatibility setting.

##### `@optional`

BetterDocs accepts an `@optional` tag, normally alongside `allowUnknownTags`. docaf treats
`@optional` as an explicit optionality marker in addition to the TypeScript `?` token. It
affects generated signatures, property tables, and type records; it is not a JSDoc
validation switch.

```ts
/**
 * @optional
 * @param [name] - Optional adapter name.
 */
read(name?: string): unknown;
```

An optional property can be written either way:

```ts
export interface AdapterConfig {
  retries: number;
  /** Optional adapter name. */
  name?: string;
}
```

#### Component previews

BetterDocs generates a live preview for a `@component` from its `@example` tag. docaf does
the same for Angular components, with two preview kinds:

- **Native preview** - the real Angular component is loaded through a generated preview
  registry, rendered by `docs-preview`, with controls for its inputs and an event log for
  its outputs.
- **Storybook preview** - a Storybook story is rendered in the sandboxed `docs-storybook`
  iframe (see [`@story`](#story-docaf-extension)).

A native preview is produced when an `@component` class also has one or more `@example`
tags:

```ts
/**
 * Visible label widget.
 * @component
 * @example
 * <caption>Default widget</caption>
 * <app-widget [label]="'Hello'"></app-widget>
 */
@Component({ selector: "app-widget", standalone: true, template: "..." })
export class WidgetComponent {
  /** Visible label. */
  @Input() label = "hello";
  /** Emitted when the widget is pressed. */
  @Output() pressed = new EventEmitter<string>();
}
```

- One preview is created per `@example`; the first `<caption>` line becomes the preview
  caption/name.
- Multiple `@example` tags are kept in order.
- Input defaults are parsed from the example code so the controls start from the example's
  values; the preview itself renders the component, not a transpiled copy of the example.
- An unknown preview or a component that cannot load degrades to a readable error state.
- Angular standalone components are loaded from their source; synthetic previews are
  generated for components that cannot be imported directly.

**Captions.** Use the BetterDocs `<caption>Title</caption>` first line:

```ts
/**
 * @component
 * @example
 * <caption>Example usage of method1.</caption>
 * const value = service.method1();
 */
```

**Mixing components in preview.** BetterDocs executes an example's JSX/template and can
compose several `@component` classes into one preview. docaf's native preview renders the
single documented Angular component with its controls; it does not execute arbitrary
example code as a mini application. To document a composition, publish it as a Storybook
story and reference it with `@story`. This is a deliberate Angular-native deviation.

**Editable example code.** BetterDocs' "Modify Example Code" edits a transpiled example and
reruns it in an iframe. docaf does **not** execute arbitrary `@example` code: the native
preview renders the real Angular component, and its typed inputs are the editing surface.
This is a deliberate Angular-native difference, not a runtime regression. Use the preview
controls for input changes, or publish a composed example as an `@story`.

**Wrapper, entry, and styling.** BetterDocs' `component.wrapper` and `component.entry`
options are React bundler concepts (a wrapper React component and extra bundle imports).
There is no direct docaf equivalent:

- Native Angular previews render the real component in the docs page. Provide required
  providers, styles, and assets at component level or through the site stylesheet.
- There is no per-preview wrapper hook and no generated `.entry.js` in this release.
- A local stylesheet can be copied with `--css`; component styles apply directly.
- Storybook previews get their styling from Storybook itself, inside the iframe.
- BetterDocs' CSS Modules `.postcssrc`, `styled-components` wrapper, and inline-style
  guidance are React/parcel-specific; they do not apply to Angular previews.

This row is reported as not directly supported in the parity matrix rather than documented
as a feature.

#### Customization keys

BetterDocs passes customization through `templates["better-docs"]` and the default template
in `jsdoc.json`. docaf has no configuration file; every setting is a CLI argument. The keys
map as follows.

| BetterDocs key | docaf equivalent | Notes |
| --- | --- | --- |
| `name` | `--project-name <name>` | Display name; defaults to `package.json` `name`, then the directory name. |
| `logo` | `--logo <path-or-url>` | A local file is copied to the site root; a URL is used as-is. The value is exposed as `__DOCAF_DOCS_CONFIG__.logo` and rendered by the header brand. |
| `title` | `--title <text>` | HTML `<title>` and header title; defaults to the project name. |
| `css` | `--css <paths...>` | Copies local stylesheets (or accepts `https` URLs) and links them after the built-in stylesheet. Override the `--docs-*` design tokens or any component selector. |
| `trackingCode` | `--tracking-code <html>` | Injected verbatim into the generated `index.html` `<head>`. |
| `hideGenerator` | No flag | The generated footer does not contain a generator credit, so the BetterDocs generator line is absent by default. |
| `navLinks` | `--nav-link "Label=URL"` (repeatable) | Header navigation links; parsed from `label=url`, sorted by label, exposed as `__DOCAF_DOCS_CONFIG__.navLinks`. |
| `search` | Always on | The search index and search UI are generated for every build; no separate toggle is needed. |
| `staticFiles` | `--static-files <path...>` | Files or directories copied verbatim into the generated site root. |
| `component.wrapper` / `component.entry` | Not supported | See [Wrapper, entry, and styling](#component-previews); no React bundler equivalent. |

Example:

```bash
decaf docs build \
  --project-name "Widget Kit" \
  --logo ./brand/logo.svg \
  --title "Widget Kit API" \
  --nav-link "GitHub=https://github.com/acme/widget-kit" \
  --nav-link "Guide=./workdocs/guide.md" \
  --static-files ./brand \
  --css ./brand/theme.css \
  --tracking-code '<script async src="https://analytics.example.com/script.js"></script>'
```

`--nav-link`, `--static-files`, and `--css` accept comma- or space-separated values as well as
repeated flags. Invalid `label=url` pairs or missing `--css` files fail with
`DOCAF_CONFIG_CUSTOMIZATION`; non-`https` Storybook values fail with
`DOCAF_CONFIG_STORYBOOK`.

#### Markdown and Mermaid

BetterDocs enables Markdown through the JSDoc Markdown plugin and renders Mermaid through
`jsdoc-mermaid`.

docaf renders Markdown in declaration descriptions, `@load` content, and tutorial sections
with its own renderer. Supported syntax includes headings, paragraphs, ordered and unordered
lists, fenced code blocks with language highlighting, tables, blockquotes, horizontal rules,
links, images, inline code, and emphasis.

Mermaid is **supported** with a bundled runtime, matching the BetterDocs `jsdoc-mermaid`
workflow:

- A fenced ```` ```mermaid ```` block in `@load` Markdown, a declaration description, or a
  tutorial is emitted as
  `<pre class="docs-mermaid" data-mermaid="true"><code class="language-mermaid">…</code></pre>`.
- The BetterDocs `@mermaid` tag is also supported. A doclet's diagram is published as a
  `Diagrams` section on its page; a member's diagram is labelled with the member name.
- `DocsMermaidDirective` scans rendered prose, lazily imports the bundled `mermaid` runtime,
  and replaces each fence with an accessible SVG diagram (`role="img"`). Diagrams use
  `securityLevel: "strict"` and are re-rendered when the light/dark theme changes.
- Rendering happens in the browser, so the diagram follows the same `file://` and static-host
  paths as the rest of the site. The directive runs outside Angular's zone; it does not block
  navigation or search.
- An invalid diagram keeps the original code block visible and adds a readable error message
  instead of leaving a blank frame.
- The `mermaid` package is a runtime dependency of docaf; no `jsdoc-mermaid` plugin, CDN script,
  or `--tracking-code` injection is required.

#### Tutorials, source pages, navigation, search, and default-template options

**Tutorials.** The publisher models tutorials as data records with a route, title,
description, Markdown content, ordering, and parent/child hierarchy. `@tutorial <name>` links
a doclet to a tutorial and contributes it to the tutorial page and search index. Tutorials
are supplied through `--tutorials <paths...>` (Markdown or JSON files and directories, read
recursively) or through the programmatic `DecafPublisher` / `DocumentationCompiler` options
(`tutorials: TutorialDefinition[]`). Markdown front matter supports `name`, `title`,
`description`, `parent`, and `order`. The CLI and the programmatic path use the same merged
records, routes, navigation group, pages, and search index.

```bash
docaf build --tutorials ./workdocs/tutorials
```

```ts
import { DocumentationCompiler } from "@decaf-ts/docaf";
import { DecafPublisher } from "@decaf-ts/docaf";

const compiler = new DocumentationCompiler({
  project: { name: "widget-kit", version: "1.0.0" },
  rootNames: ["src"],
  publisher: {
    tutorials: [
      {
        name: "getting-started",
        title: "Getting started",
        content: "# Install\n\nnpm install widget-kit",
        order: 0,
      },
    ],
  },
});
await compiler.build();
```

**Source pages.** Source metadata (file name, path, line) is published for every doclet and
the Angular target renders a source view with line numbers and a back link. Source text is
not embedded in the snapshot; only location metadata is.

**Navigation.** The sidebar is built from the published doclet kinds, inheritance,
`@category`/`@subcategory`, and tutorials. It includes breadcrumbs, a table of contents,
related symbols, and member navigation. This is the same information BetterDocs exposes.

**Search.** A stable search index is always generated from doclets, tags, and tutorials, and
the Angular site ships the search UI with keyboard focus (`/`) and an empty state. BetterDocs
requires `templates.default.search: true`; docaf has no equivalent switch because search is
always on.

**Default-template options.**

| Default-template option | docaf equivalent |
| --- | --- |
| `readme` | Not used. The docs home page is a generated explore layout; `README.md` is composed separately by `npm run readme`. |
| `recurse` | Implicit in the `--include` glob (`**` recurses). |
| `encoding` | Always UTF-8. |
| `destination` | `--output`. |
| `staticFiles.include` | `--static-files`. |
| `cleverLinks` / `monospaceLinks` | No toggle; docaf renders its own link styles. `@see` references are resolved through the link registry. |
| `search` | Always on. |

#### BetterDocs parity matrix

This is the plan's parity matrix, with the location in this guide that covers each row and
the current implementation state. States use `P` (present and proven), `PART` (present but
partial), and `GAP` (not supported).

| BetterDocs capability | docaf today | State | Where covered | Note |
| --- | --- | --- | --- | --- |
| Install and run theme (`jsdoc -t`, `opts.template`) | `npm i @decaf-ts/docaf @decaf-ts/cli`, `decaf docs build`, or the `-t` compatibility shim | P | [Install and run](#install-and-run) | `decaf docs` is canonical; `jsdoc -t ./node_modules/@decaf-ts/docaf/jsdoc` (Node >= 20.19) maps the existing jsdoc config and delegates to the docaf build; the package-root alias works on the same range. |
| TypeScript support: transpile, type/interface/property conversion | `TypeScriptPlugin`, `TypeConverter`, one shared `ts.Program` | P | [TypeScript support](#typescript-support) | No transpilation; native AST extraction. |
| `@category` / `@subcategory` navigation | `CategoryPlugin` | P | [`@category` / `@subcategory`](#category--subcategory) | Same tag semantics. |
| `@component` extraction | `ComponentPlugin`, `AngularComponentExtractor` | P | [`@component`](#component) | Angular only; inherited inputs/outputs supported. |
| `@component` live preview from `@example` | `PreviewBuilder`, preview registry, `DocsPreviewComponent` | P | [Component previews](#component-previews) | Native Angular preview; self-hosted proof in the e2e suite. |
| Editable example code ("Modify Example Code") | Typed preview controls; no in-browser code editor | GAP | [Editable example code](#component-previews) | Deliberate Angular-native difference; composed examples use `@story`. |
| Component wrapper / entry / styling hooks | No React-style wrapper/entry | GAP | [Wrapper, entry, and styling](#component-previews) | Angular-native styling only; no wrapper/entry hook; `--css` for site styles. |
| `@story` iframe reference | `StorybookPlugin`, `DocComponentPreviewModel.kind`, `docs-storybook`, CLI flags | P | [`@story`](#story-docaf-extension) | New docaf extension. |
| `@load` Markdown include | `LoadPlugin`, path hardening | P | [`@load`](#load) | Traversal rejected; missing file is a build error. |
| `typedef(import(...))` workaround | `ImportTypePlugin` native resolution | P | [`typedef(import(...))`](#typedefimport) | Compat deletion mode available programmatically. |
| `@optional` | TypeScript `?` plus explicit `@optional` | P | [`@optional`](#optional) | Affects signatures/properties; explicit test exists. |
| Mermaid diagrams (`jsdoc-mermaid`) | Fenced `mermaid` and `@mermaid` tags hydrated by the bundled Mermaid runtime and `DocsMermaidDirective` | P | [Markdown and Mermaid](#markdown-and-mermaid) | Lazy-loaded, theme-aware, strict-security SVG rendering; tags become a Diagrams section. |
| Customization: `name`, `logo`, `title`, `css`, `trackingCode`, `hideGenerator`, `navLinks`, `search`, `staticFiles` | CLI flags and renderer config | P | [Customization keys](#customization-keys) | `--css` overrides the built-in stylesheet; `hideGenerator` is implicit; `search` is always on. |
| Search | `SearchIndexBuilder`, search UI | P | [Tutorials, source pages, navigation, search](#tutorials-source-pages-navigation-search-and-default-template-options) | Always generated. |
| Navigation tree, breadcrumbs, TOC, related symbols | Existing Angular components | P | [Navigation](#tutorials-source-pages-navigation-search-and-default-template-options) | Restyled in place. |
| Tutorials and `@tutorial` | `TutorialBuilder`, `--tutorials`, tutorial pages and navigation | P | [Tutorials](#tutorials-source-pages-navigation-search-and-default-template-options) | Markdown/JSON files or directories, front matter, hierarchy, and `@tutorial` links. |
| Source pages | `SourcePublisher`, source page | P | [Source pages](#tutorials-source-pages-navigation-search-and-default-template-options) | Location metadata only. |
| Class/interface pages | Existing page kinds | P | [TypeScript support](#typescript-support) | Rendered from the snapshot. |
| Module/namespace/event/mixin pages | `LinkRegistry` + `PageBuilder` kinds | P | [Navigation](#tutorials-source-pages-navigation-search-and-default-template-options) | Event page gap fixed in this release. |
| Default template options (`readme`, `recurse`, `encoding`, `destination`) | CLI `--include`, `--output`, UTF-8 | PART | [Default-template options](#tutorials-source-pages-navigation-search-and-default-template-options) | `readme` is not used; home page is generated. |
| Static files / tutorials directory | `--static-files`; `--tutorials` | P | [Customization keys](#customization-keys) | Static files copied verbatim; tutorial files/directories read recursively. |

#### Deviations and unsupported rows

These are the rows the implementation does **not** fully support. They are documented as
deviations rather than presented as working features:

1. **React/Vue component previews.** Component extraction and previews are Angular-only.
   React `propTypes` and Vue `props` are not read, and `component.wrapper` /
   `component.entry` (React bundler concepts) have no equivalent.
2. **Mixed-component previews.** Native previews render the documented Angular component
   with controls; they do not execute arbitrary example code that composes several
   components. Use a Storybook story for composed examples.
3. **Mermaid runtime.** The bundled runtime renders Mermaid in the browser, not at extraction
   time. The fence is still present in the snapshot as Markdown; the SVG is produced when the
   page opens, and a broken diagram falls back to its source plus an error message.
4. **`hideGenerator` key.** There is no generator line to hide, so `hideGenerator` is
   implicit rather than configurable. Use `--css` for stylesheet overrides.
5. **Default-template link flags.** `cleverLinks` and `monospaceLinks` are not configurable;
   docaf renders its own link styles and resolves `@see` through the link registry.
