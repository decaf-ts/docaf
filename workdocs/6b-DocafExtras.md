### docaf Extras

The [BetterDocs compatibility guide](./workdocs/6a-BetterDocsCompatibility.md) covers the migrated
tag, feature, and configuration surface. This guide covers what docaf adds or defines on its
own: the complete CLI reference and diagnostics, the snapshot format and determinism rules,
the Angular renderer architecture, the `@story` pipeline, Docker and self-hosting, and
the programmatic API.

#### CLI reference

`@decaf-ts/docaf` registers a `docs` command group with `@decaf-ts/cli` (through the
`cli-module` entry point, also exported as `@decaf-ts/docaf/cli-module`) and ships a direct
`docaf` binary. Both hosts expose the same `init`, `snapshot`, and `build` commands. Every
setting is a CLI argument; the CLI never reads or discovers a configuration file.

```bash
decaf docs init [options]
decaf docs snapshot [options]
decaf docs build [options]
decaf docs plugin create <id> [options]
decaf docs plugin list [options]

docaf init [options]       # direct binary, same options
docaf snapshot [options]
docaf build [options]
docaf plugin create <id> [options]
docaf plugin list [options]
```

| Command | Behavior |
| --- | --- |
| `init` | Validates the source selection, resolves paths, and creates the snapshot directory. Never writes a config file. |
| `snapshot` | Extracts sources, publishes the documentation, and writes the snapshot and build cache. No renderer runs. |
| `build` | Prepares or reuses a snapshot, then builds each selected renderer target into an isolated staging directory and publishes it atomically. |
| `plugin create <id>` | Scaffolds an installable docaf plugin package (manifest, peers, panel/page/theme/locale/generator examples). `--allowlist` adds it to `docaf.plugins`; it never installs or builds. |
| `plugin list` | Prints the effective allowlist (default bundled plugins plus project `docaf.plugins` and `--plugin` entries) with resolved ids/versions. Resolves only listed entries; never scans `node_modules` or enables anything. |

The `init`, `snapshot`, and `build` commands accept the source, customization, and target options below; `plugin create` and `plugin list` take their own options.

| Option | Default | Purpose |
| --- | --- | --- |
| `--tsconfig <path>` | `./tsconfig.json` | tsconfig used to compile the documented sources |
| `--include <patterns...>` | `src/**/*.ts` | Source include globs, space or comma separated |
| `--exclude <patterns...>` | `**/*.spec.ts **/*.test.ts **/*.d.ts` | Source exclude globs |
| `--project-name <name>` | `package.json` `name`, else directory name | Project display name |
| `--project-version <version>` | `package.json` `version` (`auto` resolves the same way) | Project version |
| `--include-private` | off | Include private declarations |
| `--snapshot-dir <path>` | `./.decaf-docs` | Snapshot and build-cache directory |
| `--snapshot-file <name>` | `snapshot.json` | Snapshot file name |
| `--plugins <names...>` | built-in set | TDS-compatible plugin names (compatibility only) |
| `--plugin <spec>` | none | Explicit plugin allowlist entry: npm package spec or path (repeatable). Extends the project `docaf.plugins` list; prefix `!` disables a default plugin. docaf never scans `node_modules` |
| `--plugin-config <json>` | none | JSON props/settings object passed to every plugin `setup` |
| `--extractors <names...>` | `angular` | Component extractors (only `angular` is implemented) |
| `--theme <name>` | built-in stylesheet | TDS-compatible theme name (compatibility only) |
| `--layout <mappings...>` | snapshot layouts | TDS-compatible layout mappings (compatibility only) |
| `--storybook-url <https-url>` | none | Hosted Storybook base used to compose `iframe.html?id=<mapped story id>` URLs |
| `--storybook-allow <origins...>` | none | Allowed `https` origins for explicit `@story-iframe` URLs |
| `--storybook-base-path <path>` | `<base-href>/storybook` | Story URL prefix for Storybook iframes, independent of `--base-href` (relative path, rooted path, or `https` URL) |
| `--logo <path-or-url>` | none | Brand logo consumed by the header |
| `--title <text>` | project name | HTML title and header title |
| `--nav-link <label=url...>` | none | Header navigation links |
| `--tracking-code <html>` | none | Snippet injected into the generated `index.html` head |
| `--static-files <paths...>` | none | Files or directories copied verbatim into the site root |
| `--css <paths...>` | none | Extra stylesheets linked after the built-in stylesheet |
| `--tutorials <paths...>` | none | Markdown/JSON tutorial files or directories (recursive) |
| `--renderer <renderer>` | `angular` | Target renderer (only `angular` is supported) |
| `--output <path>` | `./dist/docs-angular` | Target output directory |
| `--base-href <href>` | `./` | Base href emitted in `index.html` |
| `--configuration <mode>` | `production` | Angular build configuration (`production` or `development`) |
| `--routing <strategy>` | `hash` | Routing strategy (only `hash` is supported) |
| `--targets <list>` | all targets | `build` only: restrict the build to these renderers |

`--renderer` and `--targets` are mutually exclusive. `--plugins`, `--theme`, and `--layout`
are accepted with a compatibility warning; the built-in BetterDocs plugin set and the
built-in stylesheet always run. Unknown plugin or extractor names are rejected.

`--plugin` is the explicit allowlist for docaf plugins: an npm package spec or path, repeatable,
extending the `docaf.plugins` array in the project `package.json`. docaf loads only allowlisted
packages and never scans `node_modules` or auto-discovers plugins. Each plugin declares
`decaf.plugin` in its `package.json`, and docaf writes a deterministic `plugins.json` catalog
(plugin id/version, entry SHA-256, contributions, and asset refs) into the snapshot directory.
`--plugin-config` passes a JSON props/settings object to every plugin `setup`. A missing or
invalid manifest, or a missing entry, fails the build with a `DOCAF_PLUGIN_*` diagnostic; an
installed but unlisted package is ignored.

**Default bundled plugins.** docaf's default allowlist enables `@decaf-ts/docaf-plugin-component`
(`docaf-component`) and `@decaf-ts/docaf-plugin-storybook` (`docaf-storybook`), the ordinary
`decaf.plugin` packages that implement the `@component` and `@story` extraction steps as E3
`generator` contributions. They are default-on so upgrades keep the behaviour and are
individually disableable with a negated allowlist entry (`"!@decaf-ts/docaf-plugin-storybook"` in
`docaf.plugins`, or `--plugin '!@decaf-ts/docaf-plugin-storybook'`). Disabling one removes only
its contribution; disabling both leaves the pre-plugin extraction and, with no other plugins
allowlisted, writes no catalog.

**Authoring plugins.** `docaf plugin create <id>` scaffolds an installable package with a
`decaf.plugin` manifest (`apiVersion` 2, id, capabilities, entry) and peer dependencies
(`@angular/core` matching docaf's major/minor, `@decaf-ts/ui-decorators`, and
`@decaf-ts/integrations`) aligned to the running host. The package contributes an example
panel, page, theme, locale namespace, and `@generator` contribution. The workflow is
create → install (`npm install ./plugins/<id>`) → allowlist (`docaf.plugins` or `--plugin`) →
build; removing the allowlist entry disables the plugin. `docaf plugin list` prints the
effective allowlist (default bundled plugins plus project and `--plugin` entries) with resolved
versions and never enables anything. A plugin whose declared
Angular or plugin-API peer range excludes the host version fails with
`DOCAF_PLUGIN_PEER_MISMATCH` naming the plugin, peer, declared range, and installed version.
See [PLUGIN-AUTHORING.md](./PLUGIN-AUTHORING.md) for the full guide.

**Path trust.** This is a single-user local developer tool. `--output`, `--tsconfig`,
`--snapshot-dir`, and `--snapshot-file` are resolved with the operator's privileges and are
not confined against path traversal; never pass values derived from untrusted input to a
docs build.

**Caching.** Extraction and publishing are skipped when the source file contents, compiler
options, project metadata, and publisher settings are unchanged. The cache key is a stable
fingerprint written with the build cache. Renderer configuration changes do not invalidate
extraction, so switching target options reuses the snapshot. Customization flags are applied
by the Angular target at build time. `--tutorials` content, `--storybook-url` /
`--storybook-allow`, and the auto-detected story id map feed extraction; tutorial definitions
are part of the fingerprint, while the Storybook URL/origin flags and the id map contents are
not. After changing the Storybook values or `.storybook/story-id-map.json`, delete
`.decaf-docs/build-cache.json` (or change a source file) before rebuilding if you need the
previews regenerated.

**Atomicity.** Each target builds in a staging directory beside its output. Files are moved
into the output only after the build succeeds; a failed build leaves the previous output
untouched. The snapshot is written once and is verified before and after target builds; a
target that mutates it fails with `DOCAF_SNAPSHOT_MUTATED`.

#### Diagnostics

Errors are reported as `DOCAF_*` codes and the command exits with status 1. Warnings do not
fail the build.

Configuration and selection:

| Code | Meaning |
| --- | --- |
| `DOCAF_CONFIG_SOURCE` | Malformed or empty include/exclude globs |
| `DOCAF_CONFIG_TARGET_INVALID` | Invalid renderer target value (`--output`, `--routing`, `--configuration`, `--base-href`) |
| `DOCAF_CONFIG_TSCONFIG_MISSING` | `--tsconfig` path does not exist |
| `DOCAF_CONFIG_TSCONFIG_INVALID` | tsconfig cannot be parsed or converted |
| `DOCAF_PLUGIN_UNSUPPORTED` | Unknown plugin name passed to the TDS-compatibility `--plugins` option |
| `DOCAF_COMPONENT_EXTRACTOR_UNSUPPORTED` | Unknown component extractor name |
| `DOCAF_CONFIG_SNAPSHOT_UNSUPPORTED` | Empty or unsupported `--snapshot-file` / snapshot configuration |
| `DOCAF_CONFIG_TUTORIALS` | Invalid tutorial file extension, missing path, or malformed tutorial/front matter |
| `DOCAF_CONFIG_STORYBOOK` | Invalid `--storybook-url` / `--storybook-allow` value (must be `https`) |
| `DOCAF_CONFIG_CUSTOMIZATION` | Invalid `--logo`, `--title`, or `--nav-link` value |
| `DOCAF_NO_SOURCES` / `DOCAF_SOURCE_MISSING` | No source matched, or a selected source is missing |
| `DOCAF_NO_TARGETS` | No target was selected for the build |
| `DOCAF_RENDERER_UNSUPPORTED` | Renderer is not implemented |
| `DOCAF_TARGET_NOT_CONFIGURED` | Selection matched no configured target |
| `DOCAF_CLI_SELECTION_CONFLICT` | `--renderer` and `--targets` used together |
| `DOCAF_SNAPSHOT_MUTATED` | A renderer modified the published snapshot |
| `DOCAF_PACKAGE_ROOT` | The docaf package root could not be located; install it or set `DOCAF_PACKAGE_ROOT` |
| `DOCAF_PLUGIN_PEER_MISMATCH` | A plugin's `@angular/core` or `@decaf-ts/ui-decorators` peer range excludes the docaf host version |
| `DOCAF_PLUGIN_MANIFEST_INVALID` / `DOCAF_PLUGIN_MANIFEST_UNREADABLE` | Missing/invalid `decaf.plugin` manifest, unsupported `apiVersion`, or unreadable package manifest |
| `DOCAF_PLUGIN_ENTRY_MISSING` / `DOCAF_PLUGIN_ENTRY_INVALID` | The plugin entry is missing or escapes its package |
| `DOCAF_PLUGIN_PACKAGE_NOT_FOUND` / `DOCAF_PLUGIN_SPEC_INVALID` | An allowlist entry is not installed or is not a valid package name/path |
| `DOCAF_PLUGIN_PROJECT_LIST_INVALID` | `package.json` `docaf.plugins` is not an array of non-empty strings |
| `DOCAF_PLUGIN_CONFIG_INVALID` | `--plugin-config` is not valid JSON or not an object |
| `DOCAF_PLUGIN_DUPLICATE_ID` | Two allowlisted plugins declare the same manifest id |
| `DOCAF_PLUGIN_RESOLVE_FAILED` / `DOCAF_PLUGIN_LOAD_FAILED` / `DOCAF_PLUGIN_SETUP_FAILED` | The plugin could not be resolved, imported, or its `setup` threw |
| `DOCAF_PLUGIN_ASSET_INVALID` / `DOCAF_PLUGIN_ASSET_MISSING` | A plugin theme/locale asset is invalid, escapes the plugin package, or is missing |
| `DOCAF_PLUGIN_GENERATOR_HANDLER_MISSING` | A `generator` contribution names a `handler` that is not an exported constructable class in the plugin entry |
| `DOCAF_PLUGIN_SCAFFOLD_*` | `docaf plugin create` rejected the id/capabilities/allowlist or the target directory is not empty |

Extraction and publication:

| Code | Meaning |
| --- | --- |
| `DOCAF_TS_<n>` | A TypeScript diagnostic from the documented program |
| `DOCAF_ANONYMOUS_DECLARATION` | A declaration has no name to document |
| `DOCAF_IMPORT_TYPE_UNRESOLVED` | An `import("...")` type could not be resolved |
| `DOCAF_COMPONENT_DECLARATION_MISSING` / `DOCAF_COMPONENT_EXTRACTION_EMPTY` | An `@component` doclet has no class, or the extractor produced nothing |
| `DOCAF_COMPONENT_EXTRACTOR_MISSING` | No registered extractor supports the component |
| `DOCAF_LOAD_MISSING` / `DOCAF_LOAD_TRAVERSAL` | A `@load` file is unreadable or escapes the allowed roots |
| `DOCAF_STORYBOOK_PATH` / `DOCAF_STORYBOOK_TRAVERSAL` | A `@story` path is missing, absolute, or escapes the source root |
| `DOCAF_STORYBOOK_MISSING` | The referenced story file does not exist |
| `DOCAF_STORYBOOK_URL` | An explicit `@story-iframe` value is not an `https` URL |
| `DOCAF_STORYBOOK_ORIGIN` | A `@story-iframe` origin is not allowed by the configured origins |
| `DOCAF_STORYBOOK_COMPONENT_MISSING` (warning) | `@story` was used on a class without an extracted `@component` |

#### Snapshot format and determinism

`.decaf-docs/snapshot.json` is the target-independent contract between extraction and every
renderer. Its top-level shape is:

```json
{
  "schemaVersion": 1,
  "project": { "name": "widget-kit", "version": "1.0.0" },
  "build": { "id": "<stable content hash>", "sourceRevision": "<fingerprint>" },
  "tables": {
    "doclets": [],
    "tags": [],
    "types": [],
    "parameters": [],
    "returns": [],
    "signatures": [],
    "examples": [],
    "sources": [],
    "references": [],
    "components": [],
    "componentProperties": [],
    "componentEvents": [],
    "componentPreviews": [],
    "tutorials": [],
    "pages": [],
    "sections": [],
    "routes": [],
    "links": [],
    "navigation": [],
    "search": [],
    "lookups": [],
    "layouts": [],
    "manifests": []
  }
}
```

Every table is a portable array of records keyed by a stable `uid`. Models are encoded with
per-table codecs; the snapshot contains no model instances and no renderer-specific HTML.

**Determinism.** The same inputs produce a byte-stable snapshot:

- records are sorted by `uid` in every table;
- object keys are canonicalized (sorted) before hashing and serialization;
- `build.id` is a stable FNV-1a hash of the canonical table content;
- navigation, routes, search entries, and preview uids are generated in deterministic order;
- source paths use forward slashes.

The snapshot is validated on export and on hydration: schema shape, table keys, and
cross-table references must all resolve. A malformed snapshot raises
`DocsSnapshotValidationError` rather than producing a partially rendered site.

The companion `.decaf-docs/build-cache.json` stores the input fingerprint, schema version,
generation timestamp, project identity, snapshot file name, and per-table counts. It is used
only to decide whether extraction can be reused; it does not change the snapshot contract.

The generated site does not hydrate the full snapshot in the browser. Each build emits a real
`<route>/index.html` per page plus three compact classic-script payloads: `assets/docs/pages.js`
(`__DOCAF_PAGES_INDEX__`, page links and metadata only), `assets/docs/search.js`
(`__DOCAF_SEARCH_INDEX__`), and `assets/docs/navigation.js` (`__DOCAF_PAGE_NAVIGATION__`). The
runtime bulk-hydrates only the page index into the `RamAdapter`-backed `DocPageIndexModel`
repository in one pass. Full-snapshot hydration (`assets/docs/snapshot.js` or
`assets/docs/snapshot.json`) remains available to programmatic consumers and build-time static
rendering, but generated pages do not load it.

#### Angular renderer architecture

The Angular target builds a standalone static app from the snapshot. It is assembled in
`<output>/.docaf-angular-app` and then published to the output directory.

- **Generated app.** The target writes a real `<route>/index.html` for every page (and injects
  the home page into the root `index.html`), the `pages.js` / `search.js` / `navigation.js`
  data scripts, one `assets/docs/layouts/<key>.js` payload per route, a
  `DocsPageHostComponent` wildcard route for client-side enhancement, the docs runtime
  providers, the i18n data script, and a generated preview registry. The default favicon is
  the decaf icon.
- **Page resolution.** At build time `DocsPageService` resolves a route to a `DocPageModel` and
  returns the page's nested layout graph; `StaticSiteRenderer` serializes that graph into the
  page HTML and the compact per-route layout payload. In the browser
  `DocsAngularRuntime.resolveLayout` canonicalizes the route, reads the payload from the
  `__DOCAF_PAGE_LAYOUTS__` registry (injecting
  `assets/docs/layouts/<key>.js` on demand or calling a supplied `layoutLoader`), then merges
  the separate `__DOCAF_SEARCH_INDEX__` search entries and the matching
  `__DOCAF_PAGE_NAVIGATION__` navigation items. It falls back to the snapshot-backed
  `DocsPageService` only for tooling consumers that supplied a full snapshot. The loader key is
  the canonical route slug plus an FNV-1a hash, and a payload carries
  `{ version, route, navigationUid, buildId, layout }`; model nodes are tagged with
  `__model` so the runtime can reconstruct them, and relative `iframeUrl` values are rebased
  to the page.
- **Semantic blocks.** The site is composed from standalone Angular components, one per
  BetterDocs block: site layout, header, footer, brand, sidebar, navigation tree,
  breadcrumbs, table of contents, symbol header, signature, members, sections, parameters,
  returns, examples, source, code, text, search, component, preview, storybook, tutorial, and
  the page hosts. They live under `src/for-angular/components/`.
- **Rendering engine.** Components and layouts register with the Decaf rendering engine under
  semantic tags (`docs.text`, `docs.code`, `docs.members`, `docs.layout.home`,
  `docs.storybook`, and so on) through `AngularDocsRendererAdapter`. The same tag vocabulary
  keeps the page model portable across future renderer targets.
- **Previews.** Native component previews are registered under the `DOCS_ANGULAR_PREVIEWS`
  token with a generated `preview-registry.ts`. The registry imports the real standalone
  Angular component when it can, or a synthetic preview component otherwise. Static pages
  carry a deterministic `.docs-preview-host[data-preview-key]` element; `DocsPreviewComponent`
  mounts the real component inside that host, resolves recorded inputs through their public
  Angular aliases, and shows only required or populated controls. It claims each preview key
  per host container so a nested duplicate falls back instead of recursing, then releases the
  claim when the preview is destroyed. Storybook previews are skipped by the native registry
  and rendered by `docs-storybook`.
- **Navigation state.** `DocsNavigationStateService` keeps the sidebar's open/closed groups and
  scroll offset in a shared module-level store mirrored to
  `sessionStorage["docaf:nav-state:v1"]` (debounced writes). The active route is read from the
  hash (the generated site uses hash routing) or the pathname, ancestors of the active page
  auto-expand, and the active link gets `aria-current="page"`. On the next page the sidebar
  restores the saved offset, or reveals the active item when there is no saved offset, so
  navigation does not reset the menu.
- **File protocol support.** The build rewrites the output for `--base-href ./`: relative
  asset URLs, a classic script bundle, a history shim for hash routing, and
  page-index/search/navigation/i18n data scripts. The site works when `index.html` is opened
  directly from disk.
- **Styling and accessibility.** The target ships a single docs stylesheet with light and
  dark tokens, a responsive three-zone layout (sidebar, article, TOC), a slim sticky header,
  keyboard-operable drawers and search, skip links, labelled scroll regions, and reduced
  motion handling.
- **Mermaid diagrams.** Fenced `mermaid` blocks are marked by `renderMarkdown` and hydrated
  in the browser by `DocsMermaidDirective`, which lazily loads the bundled `mermaid` runtime
  and renders a strict-security SVG. `@mermaid` tags are published by `PageBuilder` into a
  `Diagrams` section on the owning page (member diagrams are labelled with the member name).
  The diagram is re-rendered when the theme changes; a broken diagram keeps its source visible
  and shows a readable error. The runtime is lazy, so pages without diagrams do not pay its
  cost.
- **Storybook catalog.** When `storybook-static/` exists, the target copies it into the
  configured Storybook prefix (default `<base-href>/storybook`) and rewrites each `@story`
  iframe that has no hosted URL to the relative `iframe.html?id=<storyId>&viewMode=story` URL,
  so the default build renders live stories locally. `--storybook-base-path` overrides the
  prefix; a configured `https` prefix is used as-is and is not copied. Previews already
  composed with `--storybook-url` keep that hosted URL. The npm `docs` and `docs:decaf`
  scripts run `npm run build-storybook` first.
- **Customization.** `__DOCAF_DOCS_CONFIG__` carries `logo`, `title`, `navLinks`, and the
  build-selected `slogan` into the renderer. `trackingCode` is injected into `index.html`, and
  `staticFiles` are copied into the public site root. Without a configured `logo`, the build
  falls back to the bundled decaf icon for both the brand and the favicon.
- **Footer slogan.** At build time docaf reads the documented repository's
  `workdocs/assets/slogans.json`; when that file is absent it combines the slogans from the
  installed `node_modules/@decaf-ts/*` packages, and when none exist it uses the decaf CLI
  fallback (`Decaf: strongly brewed TypeScript.`). One slogan is chosen at random and rendered
  under the footer text.

#### Theming

The renderer ships a three-tier token contract and four complete themes. Token values are
declared once and resolved through the tiers:

| Tier | Examples | Owned by |
| --- | --- | --- |
| Primitive | `--docaf-color-blue-600`, `--docaf-space-4`, `--docaf-radius-2` | core |
| Semantic | `--docs-bg`, `--docs-surface`, `--docs-border`, `--docs-text`, `--docs-accent`, `--docs-code-bg`, `--docs-focus-ring` | theme |
| Component | `--docs-header-height`, `--docs-preview-stage-bg`, `--docs-code-bg`, `--docs-focus-ring` | component + theme |

The shipped themes are selected from the header picker (or by setting `data-theme` on
`<html>`) and persisted in `localStorage("docs-theme")`; `dark` is also the default when the
OS prefers a dark colour scheme:

| `data-theme` | Colour scheme | Notes |
| --- | --- | --- |
| `light` | light | default light palette |
| `dark` | dark | night palette; also follows `prefers-color-scheme` |
| `solar` | light | warm, high-readability palette |
| `contrast` | dark | high-contrast black and yellow palette |

Every generated site includes a token reference at `#/theming` (for this repository,
`./docs/index.html#/theming`) listing the tiers, semantic tokens, and shipped themes.

Themes and brand overrides are also CSS files, matching the BetterDocs `css` customization
key. Pass one or more local stylesheets (or `https` URLs) with `--css`:

```bash
docaf build --css ./workdocs/assets/brand.css
```

Local stylesheets are copied into the site root and linked after the built-in stylesheet, so
they win on equal specificity. Override the semantic tier and leave primitives to the core;
component tokens stay owned by the component and are overridden only when the component is
intentionally restyled. An example:

```css
:root {
  --docs-accent: var(--docaf-color-blue-600);
  --docs-accent-soft: var(--docaf-color-slate-50);
  --docs-radius: var(--docaf-radius-1);
}
:root[data-theme="dark"] {
  --docs-accent: var(--docaf-color-blue-400);
}
.docs-mermaid {
  border-style: dashed;
}
```

Additional tokens remain available: surfaces and text (`--docs-bg`, `--docs-surface`,
`--docs-text`, `--docs-muted`, ...), accents and states (`--docs-accent-*`, `--docs-danger`,
`--docs-border*`), typography and layout (`--docs-font-*`, `--docs-text-xs` through
`--docs-text-2xl`, `--docs-space-*`, `--docs-radius-*`, `--docs-header-height`,
`--docs-content-max`), code blocks (`--docs-code-*`), and motion/focus (`--docs-motion`,
`--docs-focus-ring`). Plugins contribute themes and panels; see
[PLUGIN-AUTHORING.md](./PLUGIN-AUTHORING.md) for the `@theme`/`@panel` contributions, the
slot map, and a runnable theme + panel plugin example.

#### `@story` pipeline

`@story` is a docaf extension, not a BetterDocs feature. It is additive to the component
pipeline: a class with `@component`, `@example`, and `@story` gets both a native preview
and a Storybook preview.

Tag syntax:

```ts
/**
 * @component
 * @story ./widget.stories.ts
 * @story-export Primary
 * @story-iframe https://stories.example.com/iframe.html?id=widget--primary
 */
```

`@story` takes a relative story file path; `@story-export` defaults to `Default`;
`@story-iframe` is the explicit hosted URL escape hatch and must be `https` plus an
allowed origin. A class can use the file form, the iframe form, or both. The legacy
`@storybook`, `@storybook-export`, and `@storybook-iframe` spellings are accepted as aliases
and resolve to the same tags; the plugin name, preview kind, flags, and diagnostics retain the
`storybook` name because they describe the embedded Storybook product.

Extraction steps:

1. `ComponentPlugin` extracts the Angular component and its inputs/outputs.
2. `StorybookPlugin` reads `@story`, `@story-export`, and `@story-iframe`.
3. The story file is resolved relative to the documented source file and confined to the
   documented source root. Absolute paths and `..` traversal are rejected.
4. The story id is the `.storybook/story-id-map.json` mapping for `<storyFile>#<export>` when
   one exists, otherwise the derived `<kebab(file-basename-without-.stories)>--<kebab(export)>`
   id (or the `id` query parameter of an explicit iframe URL).
5. A `DocComponentPreviewModel` with `kind: "storybook"` is written, `component.previewUids`
   is updated, and the record is exported to the snapshot.

Iframe security contract:

- `sandbox="allow-scripts"` with an opaque origin, even for a same-origin Storybook
  URL, so framed content cannot reach `window.parent`, `parent.localStorage`, or
  strip its own sandbox;
- `referrerpolicy="no-referrer"`;
- `loading="lazy"`;
- no `allow-top-navigation` and no `allow-popups`;
- fixed responsive height with an expand/collapse control;
- loading, error, and "URL not configured" states;
- an external-open link uses `rel="noopener noreferrer"`.

Because the iframe is opaque-origin, storybook module and stylesheet loads are
cross-origin. The host must send `Access-Control-Allow-Origin` for the storybook
assets: GitHub Pages does this by default, and the bundled `docs-site` nginx config
does the same for self-hosting.

Configuration:

```bash
decaf docs build \
  --storybook-url https://stories.example.com \
  --storybook-allow https://stories.example.com
```

`--storybook-url` composes `${base}/iframe.html?id=<storyId>` for stories that do not provide
an explicit iframe. `--storybook-allow` is the allowlist for `@story-iframe` origins; the
base URL's origin is added automatically. Both must be `https`. `--storybook-base-path`
overrides the prefix used for story iframes independently of `--base-href` (relative path,
rooted path, or `https` URL) and defaults to `<base-href>/storybook`, so the default build is
unchanged. The npm `docs` and `docs:decaf` scripts run `npm run build-storybook` before the
docaf build, so a local `storybook-static/` is copied to that prefix and stories render live
without a hosted Storybook; `--storybook-url`, `--storybook-allow`, and explicit
`@story-iframe` URLs stay `https`-only because they cross an origin boundary.

When a `.storybook/story-id-map.json` exists under the project root, docaf auto-detects it and
uses its real Storybook ids for `<storyId>`, falling back to the file-name-derived id for
missing entries. A programmatic build can pass the mapping directly as `storybookIdMap` (a
`<storyFile>#<Export>` to id record) to `DocumentationCompiler`/`DocsPipeline`, or
`resolveDocsConfig` can read a non-default file with its `storybookIdMap` path option. The
file is generated from `storybook-static/index.json`. Map shape, static-build requirements,
and serving the docs beside a static Storybook are in the
[Storybook guide](./workdocs/6d-Storybook.md).

#### Docker and self-hosting

The published image is `ghcr.io/decaf-ts/docaf`. Its entrypoint is `decaf docs`, so the first
argument is the subcommand.

```bash
docker run --rm \
  -v "$PWD:/workspace" \
  -v "$PWD/dist:/output" \
  ghcr.io/decaf-ts/docaf:latest \
  build --tsconfig /workspace/tsconfig.json --include "src/**/*.ts" \
  --output /output/docs --base-href ./
```

The mount contract is fixed: `/workspace` holds the project and must be writable because
docaf writes the snapshot and build cache under the project root; `/output` receives
generated sites. The image runs as the non-root `node` user. Registry tokens are passed as a
BuildKit secret, never as a build argument:

```bash
DOCKER_BUILDKIT=1 docker build \
  --secret id=TOKEN,env=NPM_TOKEN \
  -t ghcr.io/decaf-ts/docaf:latest .
```

The repository ships `bin/docker-smoke.sh`, which builds the image, runs a real
`decaf docs build` against a throwaway project, and asserts the rendered site and snapshot.
The image also links the package's direct `docaf` binary, so
`docker run --entrypoint docaf <image> build ...` works alongside the default
`decaf docs` entrypoint. Image build, registry-token handling, mount permissions, smoke-test variables, CI
publishing, and the CSP/hosting recommendation are in [DOCKER.md](./DOCKER.md).

The `docs` and `docs-site` Docker stages are self-contained: they install the project,
compose the README, and run `bin/docaf.mjs` over this repository's `src/` without a mounted
project. Build the static site with `docker build --target docs-site -t decaf-ts/docaf-docs .`
or copy it from the `docs` stage (see [DOCKER.md](./DOCKER.md)).

**Self-hosting.** This repository documents itself. `npm run docs` composes the README,
builds the Storybook catalog, removes the old site, builds docaf, and runs the direct `docaf`
binary with the local package; `npm run docs:decaf` runs the same build through the
`decaf docs` cli-module path:

```bash
npm run readme         # compose README.md from workdocs/
npm run build-storybook # static catalog in storybook-static/ for live @story previews
npm run docs           # readme + storybook + build + self-hosted API site into docs/ via docaf
npm run docs:decaf     # the same build through `decaf docs build`
```

The generated site lives in `docs/` and is published from the repository. The build resolves
`@decaf-ts/docaf` from the local workspace, not from the registry.

#### Programmatic API

The package exports a framework-neutral pipeline. The main entry points are:

```ts
import {
  DocumentationCompiler,
  DocsPipeline,
  DecafPublisher,
  exportDocsSnapshot,
  hydrateDocsSnapshot,
  validateDocsSnapshot,
} from "@decaf-ts/docaf";
import {
  createDocsCommand,
  resolveDocsConfig,
  resolveDocsInputs,
  selectTargets,
  DocsCliOrchestrator,
} from "@decaf-ts/docaf/cli";
import { AngularDocsBuildTarget } from "@decaf-ts/docaf/build";
```

| API | Purpose |
| --- | --- |
| `DocsPipeline` | Runs the plugin pipeline over a `ts.Program` and returns the generated store, doclets, program, and diagnostics. |
| `DocumentationCompiler` | One-call `extract()`, `publish()`, and `build()` entry point; accepts project metadata, source roots or include globs, compiler options, `storybookUrl`, `storybookOrigins`, `storybookIdMap` (`<storyFile>#<Export>` to story id), publisher options (including `tutorials`), database, and snapshot identity. |
| `DecafPublisher` | Runs prune, sort, signatures, modules, links, tutorials, navigation, pages, search, and persistence over a dataset. |
| `exportDocsSnapshot` / `hydrateDocsSnapshot` | Serialize a database to `DocsSnapshotV1` and restore it; both validate the snapshot. |
| `validateDocsSnapshot` | Validates schema shape and cross-table references. |
| `createDocsCommand` | Builds the `docs` commander command group for a custom CLI host. |
| `resolveDocsConfig` / `resolveDocsInputs` | Resolve CLI options into a config and select/fingerprint the source files. |
| `DocsCliOrchestrator` | Runs snapshot or full build mode with caching, staging, and atomic publish. |
| `AngularDocsBuildTarget` | Prepares and builds the Angular site from a snapshot; honors `output.storybookBasePath` / `storybook.basePath` and the default `<baseHref>/storybook` Storybook prefix. |

Example: build a snapshot without the CLI.

```ts
import { DocumentationCompiler } from "@decaf-ts/docaf";

const compiler = new DocumentationCompiler({
  project: { name: "widget-kit", version: "1.0.0" },
  rootNames: ["src"],
  storybookUrl: "https://stories.example.com",
  storybookOrigins: ["https://stories.example.com"],
});

const result = await compiler.build();
console.log(result.snapshot.build.id, result.pages.length);
```

The Angular-specific rendering surface is exported from `@decaf-ts/docaf/for-angular`, and
the UI models and layouts from `@decaf-ts/docaf/ui`.
