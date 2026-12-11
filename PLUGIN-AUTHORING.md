# Authoring docaf plugins

A docaf plugin is an installable npm package that customizes the documentation site
through the Decaf plugin API. docaf treats every rendered region as a slot with a
built-in default panel, so a plugin adds panels, pages, themes, locale namespaces, and
build-time generators without forking the renderer.

This guide covers the full lifecycle: **scaffold → install → allowlist → build → see the
panel**, how to disable a plugin, and the manifest, peer, and allowlist rules. The CLI
reference lives in [CLI.md](./CLI.md); the plugin extras are summarized in
[workdocs/6b-DocafExtras.md](./workdocs/6b-DocafExtras.md).

## Quick start

```bash
# 1. Scaffold a plugin package (adds it to docaf.plugins when --allowlist is passed)
docaf plugin create acme-panel --title "Acme Panel" --allowlist

# 2. Install it so the package resolves from node_modules
npm install ./plugins/acme-panel

# 3. Build the docs site (the allowlist entry from step 1 is already in package.json)
docaf build --tsconfig ./tsconfig.json --include "src/**/*.ts" --renderer angular --output ./docs

# 4. Open the generated site: the panel renders in the header and the page at #/plugins/acme-panel
```

`docaf plugin create <id>` writes a self-contained package under `./plugins/<id>` (override
with `--dir`). It emits:

| File | Purpose |
| --- | --- |
| `package.json` | Package identity, `decaf.plugin` manifest, and peer dependencies |
| `index.ts` | Plugin entry with a panel, page, theme, locale, and generator contribution |
| `assets/<id>.css` | Theme stylesheet |
| `assets/<id>.en.json` | Locale namespace messages |
| `README.md` | Install/allowlist/build/disable notes for the plugin |

By default the scaffolder derives the package name `docaf-plugin-<id>` and aligns the
peer dependencies to the docaf host that generated it (see [Peer dependencies](#peer-dependencies)).
Pass `--package-name @acme/docaf-acme-panel` to use a scoped name, and `--capabilities` to
override the manifest capabilities.

### See it in the build

The scaffolded package contributes something to each surface, so you can verify the build
quickly:

- a panel with class `docaf-<id>-panel` mounted in the `docs.header` slot;
- a page at route `#/plugins/<id>`;
- a theme stylesheet copied to `assets/plugins/<id>/assets/<id>.css` and linked in `index.html`;
- a locale namespace merged into `assets/i18n/en.js`;
- a `generator` contribution in the `plugins.json` catalog (used by generator plugins; see
  [Generators](#generators)).

## Allowlist model

docaf never scans `node_modules` and never auto-discovers plugins. A plugin is active only
when it is on the **allowlist** for the build:

- docaf's default allowlist (the bundled `docaf-component` and `docaf-storybook` generator
  plugins, which load by default and are removed with a `!<spec>` entry), then
- the project `package.json` `docaf.plugins` array, and/or
- one or more repeatable `--plugin <spec>` flags (npm package name or filesystem path).

The default, project, and CLI entries are merged (deduplicated: defaults first, then project
entries, then CLI). An installed but unlisted package is ignored. A `!<spec>` entry removes a
default plugin; for every other plugin, removing its entry and rebuilding is the only way to
disable it — there is no auto-enable path.

### Inspect the allowlist

```bash
docaf plugin list                 # effective allowlist, resolved ids/versions
docaf plugin list --plugin ./plugins/acme-panel
docaf plugin list --json          # machine-readable { plugins, errors }
```

`docaf plugin list` resolves only entries on the effective allowlist (the default bundled
plugins plus project and `--plugin` entries). It never scans `node_modules`, never loads or
runs a plugin entry, and never writes a catalog or otherwise enables anything. Listing is a
read-only inspection.

## Manifest

The host reads the plugin declaration from `package.json`:

```json
{
  "name": "docaf-plugin-acme-panel",
  "version": "0.1.0",
  "type": "module",
  "main": "./index.ts",
  "exports": { ".": "./index.ts" },
  "peerDependencies": {
    "@angular/core": "^21.2.0",
    "@decaf-ts/ui-decorators": "^1.4.0",
    "@decaf-ts/integrations": "^1.5.0"
  },
  "decaf": {
    "plugin": {
      "apiVersion": 2,
      "id": "acme-panel",
      "capabilities": ["panels", "pages", "theme", "i18n", "generator", "docs"],
      "entry": "./index.ts"
    }
  }
}
```

- `apiVersion` must be a supported plugin API version (`2` in this release).
- `id` must match `^[a-z0-9][a-z0-9._-]*$` and is unique across the allowlist.
- `capabilities` come from the Decaf capability vocabulary (`panels`, `pages`, `theme`,
  `i18n`, `generator`, `docs`, `flow`, `assets`, and others).
- `entry` (or `main`/`exports`) points at the module the host loads to collect contributions.

The host validates the manifest and entry before loading the plugin. A missing/invalid
manifest, unsupported API version, or missing entry fails the build with a `DOCAF_PLUGIN_*`
diagnostic naming the plugin and the offending field.

## Peer dependencies

A docaf plugin renders inside docaf's Angular application and uses the Decaf plugin SDK, so
it declares peers instead of bundling them:

- `@angular/core` must be compatible with the Angular version docaf builds with.
- `@decaf-ts/ui-decorators` provides the plugin decorators and contribution types.
- `@decaf-ts/integrations` provides the `definePlugin` SDK helper.

The scaffolder writes `^<major>.<minor>.0` ranges derived from the running docaf host, so a
freshly scaffolded plugin matches the host by construction. Keep these in sync when you
upgrade docaf or Angular.

When a plugin declares a peer range that excludes the host's installed Angular or
`@decaf-ts/ui-decorators` version, the build fails before loading it with a clear
`DOCAF_PLUGIN_PEER_MISMATCH` diagnostic that names the plugin, the peer package, the declared
range, and the installed version. To fix it, widen the plugin's peer range to include the
host version (or install the docaf release the plugin targets).

## Contributions

The plugin entry exports decorated classes and a `definePlugin` definition. The host collects
decorator metadata from the module exports and runs the definition's `setup`.

```ts
import { Component } from "@angular/core";
import { definePlugin } from "@decaf-ts/integrations/plugins/sdk";
import { generator, locale, page, panel, theme } from "@decaf-ts/ui-decorators/plugin";

@panel({ id: "acme-panel.panel", slot: "docs.header", title: "Acme panel", order: 100 })
@Component({
  selector: "docaf-acme-panel-panel",
  standalone: true,
  template: `<aside class="docaf-acme-panel-panel">Acme panel</aside>`,
})
export class AcmePanelPanelComponent {}

@page({ id: "acme-panel.page", path: "plugins/acme-panel", title: "Acme page" })
@Component({
  selector: "docaf-acme-panel-page",
  standalone: true,
  template: `<main class="docaf-acme-panel-page"><h1>Acme page</h1></main>`,
})
export class AcmePanelPageComponent {}

@theme({ id: "acme-panel.theme", name: "acme-panel", stylesheets: ["./assets/acme-panel.css"] })
export class AcmePanelTheme {}

@locale({ id: "acme-panel.locale", namespace: "acme-panel", files: ["./assets/acme-panel.en.json"] })
export class AcmePanelLocale {}

@generator({ id: "acme-panel.generator", phase: "after-parse", handler: "AcmePanelGenerator" })
export class AcmePanelGenerator {
  afterParse(): void {
    // rewrite the emitted doclets here
  }
}

export const plugin = definePlugin({
  id: "acme-panel",
  contributions: [
    AcmePanelPanelComponent,
    AcmePanelPageComponent,
    AcmePanelTheme,
    AcmePanelLocale,
    AcmePanelGenerator,
  ],
});
```

- **Panels** target a slot (`docs.header`, `docs.sidebar`, and so on), optionally with
  `replaces` (override a built-in panel) and `scope` (target routes, page kinds, or tags).
- **Pages** map a route `path` to an Angular component.
- **Themes** declare a `name` and one or more stylesheets. Local stylesheets are copied into
  `assets/plugins/<id>/...`; `https://` stylesheets pass through.
- **Locales** declare a `namespace` and locale files that are merged into the site's i18n
  bundle by namespace.

The generated Angular application statically imports every allowlisted plugin entry and
AOT-compiles its `@Component` decorators. TypeScript-source entries are added to the generated
`tsconfig` automatically; ship compiled output if your entry imports sibling modules that are
not part of the Angular compilation.

## Slot map

Every rendered region is a named slot. The design slot names below are the composition
contract; each maps to a shipped `docs-plugin-v1` key, which is the string you pass to
`@panel({ slot })`. The shipped `docs.*` key is authoritative; the design label is
documentation-only, so no code alias is needed. The frozen vocabulary
(`DOCS_SLOT_VOCABULARY`, exported from `@decaf-ts/docaf/for-angular`) also adds page-kind slots (`docs.page.class`,
`docs.page.component`, `docs.page.tutorial`, `docs.page.source`, `docs.page.home`,
`docs.page.generic`) and leaf slots (`docs.text`, `docs.link`, `docs.brand`, `docs.markdown`, ...).

| Design slot | Shipped panel slot key | Purpose | Built-in |
| --- | --- | --- | --- |
| `site.header` | `docs.header` | Brand, nav links, search, theme picker, locale | `DocsHeaderComponent` |
| `site.sidebar` | `docs.sidebar`, `docs.navigation` | Navigation tree, search-in-nav | `DocsSidebarComponent` / `DocsNavigationItemsComponent` |
| `page.header` | `docs.breadcrumbs`, `docs.symbol` | Breadcrumb, kicker, title, badges | `DocsBreadcrumbsComponent` / `DocsSymbolComponent` |
| `page.hero` | `docs.page.home` | Landing hero, install, intent cards | `DocsHomePageComponent` |
| `page.sections` | `docs.sections` | Ordered section renderers | `DocsSectionsComponent` |
| `tag.component` | `docs.component`, `docs.preview` | Component preview and designed fallback | `DocsComponentMetadataComponent` / `DocsPreviewComponent` |
| `tag.story` | `docs.storybook` | Storybook embed and unavailable state | `DocsStorybookComponent` |
| `tag.mermaid` | `docs.markdown` | Diagram inside prose | `DocsTutorialComponent` / `DocsMermaidDirective` |
| `tag.example` | `docs.examples`, `docs.code` | Code examples | `DocsExamplesComponent` / `DocsCodeComponent` |
| `page.toc` | `docs.toc` | On-this-page navigation | `DocsTocComponent` |
| `site.footer` | `docs.footer` | Links, version, edit page, feedback | `DocsFooterComponent` |

A panel adds beside the built-in default by using the same slot with a higher `order`, or
replaces it with `replaces: "<slot key>"` (the built-in panel id equals the slot key),
optionally scoped with `scope: { routes, kinds, tags }`.

### Generators

A `generator` contribution pairs a build-time `phase` (`before-parse`, `new-doclet`,
`after-parse`) with a `handler` id the host resolves against the plugin's exported handler
class. docaf constructs that class once per run with a `DocsGeneratorContext` (the generated
store, tag resolver, component extractors, allowed roots, and Storybook settings) and invokes
only the hook for the declared phase (`before-parse` → `beforeParse`, `new-doclet` →
`newDoclet`, `after-parse` → `afterParse`). Generator plugins run in the extraction pipeline;
their contribution is also recorded in `plugins.json`. The scaffold ships a no-op `after-parse`
handler; replace its placeholder method with the matching hook (`afterParse` for `after-parse`)
to run generation.

Handlers are build-time code, so a plugin that contributes only `generator` is not imported
into the generated Angular application (its Module may use Node APIs such as `node:fs`).

### Bundled generator plugins

docaf itself ships the two generator plugins that implement the historical built-ins, enabled
through its **default allowlist**:

| Package | Plugin id | Phase | Order |
| --- | --- | --- | --- |
| `@decaf-ts/docaf-plugin-component` | `docaf-component` | `new-doclet` | 200 |
| `@decaf-ts/docaf-plugin-storybook` | `docaf-storybook` | `new-doclet` | 300 |

The pipeline no longer hard-codes the `@component` and `@story` steps; these packages provide
them as ordinary `decaf.plugin` `generator` contributions, so they resolve, load, and catalog
exactly like any other plugin. Because they are default-on, an upgrade keeps the extraction
behaviour; disable either with a negated allowlist entry (see [Disable](#disable)).

## Theming

The generated site ships a three-tier token contract and four complete themes. Every themed
value is declared once and resolved through the tiers:

| Tier | Examples | Owned by |
| --- | --- | --- |
| Primitive | `--docaf-color-blue-600`, `--docaf-space-4`, `--docaf-radius-2` | Core |
| Semantic | `--docs-bg`, `--docs-surface`, `--docs-border`, `--docs-text`, `--docs-accent`, `--docs-code-bg`, `--docs-focus-ring` | Theme |
| Component | `--docs-header-height`, `--docs-preview-stage-bg`, `--docs-code-bg`, `--docs-focus-ring` | Component + theme |

Themes are selected from the header picker (or by setting `data-theme` on `<html>`) and the
choice is persisted in `localStorage("docs-theme")`, re-applied before first paint. `dark` is
also the default when the reader's OS prefers a dark colour scheme.

| `data-theme` | Colour scheme | Notes |
| --- | --- | --- |
| `light` | light | Default light palette |
| `dark` | dark | Night palette; also follows `prefers-color-scheme` |
| `solar` | light | Warm, high-readability palette |
| `contrast` | dark | High-contrast black and yellow palette |

Every generated site includes a token reference at `#/theming` (in this repository, open
`./docs/index.html#/theming` after a build) that lists the tiers, the semantic tokens, and the
shipped themes.

A plugin theme contributes a stylesheet through `@theme`; the build links it after the
built-in stylesheet, so it can redefine the semantic tier and any component selector. Scope a
palette to `:root[data-theme="<name>"]` to keep it opt-in, or target `:root` for an always-on
brand override. Primitive tokens stay owned by the core; component tokens are overridden only
when the component is intentionally restyled.

## Runnable example: theme + panel plugin

Scaffold, install, and allowlist a plugin that adds a header panel and a brand theme, then
build the site:

```bash
docaf plugin create acme-theme --title "Acme Theme" \
  --capabilities theme panels --allowlist
npm install ./plugins/acme-theme
docaf build --tsconfig ./tsconfig.json --include "src/**/*.ts" \
  --renderer angular --output ./docs
```

Replace the scaffolded `plugins/acme-theme/index.ts` with this focused entry (`--allowlist`
already added the package to `docaf.plugins`):

```ts
import { Component } from "@angular/core";
import { definePlugin } from "@decaf-ts/integrations/plugins/sdk";
import { panel, theme } from "@decaf-ts/ui-decorators/plugin";

@panel({
  id: "acme-theme.panel",
  slot: "docs.header", // design slot: site.header
  title: "Acme support",
  order: 100,
})
@Component({
  selector: "docaf-acme-theme-panel",
  standalone: true,
  template: `<a class="acme-theme-panel" href="https://example.com/support">Support</a>`,
})
export class AcmeThemePanelComponent {}

@theme({
  id: "acme-theme.theme",
  name: "acme-theme",
  stylesheets: ["./assets/acme-theme.css"],
})
export class AcmeTheme {}

export const plugin = definePlugin({
  id: "acme-theme",
  contributions: [AcmeThemePanelComponent, AcmeTheme],
});
```

`plugins/acme-theme/assets/acme-theme.css` is copied under `assets/plugins/acme-theme/` and
linked after the built-in stylesheet. Map the semantic tier onto primitives instead of
inventing new values:

```css
.acme-theme-panel {
  padding: 0.25rem 0.75rem;
  border: 1px solid var(--docs-border);
  border-radius: var(--docs-radius);
}

:root {
  --docs-accent: var(--docaf-color-blue-600);
  --docs-accent-soft: var(--docaf-color-slate-50);
}
```

After the build the panel renders in the site header and the tokens apply site-wide. For an
opt-in palette instead of an always-on override, scope the token block to
`:root[data-theme="acme-theme"]` and set `data-theme` to `acme-theme`; the built-in picker
ships `light`, `dark`, `solar`, and `contrast`.

## Disable

Remove the package from the `docaf.plugins` allowlist (or drop the `--plugin` flag) and
rebuild. The plugin's panel, page, theme, locale, and assets disappear from the generated
site. Nothing else changes, and no other plugin is enabled by the removal.

To disable a **default-on** plugin (such as the bundled component or storybook generator),
prefix the same spec with `!` in `docaf.plugins` or `--plugin`:

```json
{ "docaf": { "plugins": ["!@decaf-ts/docaf-plugin-storybook"] } }
```

```bash
docaf build ... --plugin '!@decaf-ts/docaf-plugin-component'
```

Disabling one bundled plugin removes only its contribution; disabling both leaves the
pre-plugin extraction and, with no other plugins allowlisted, writes no `plugins.json` catalog.

## Reproducibility

The scaffolder writes deterministic files (stable key order, fixed template content), so two
scaffolds of the same plugin id are byte-identical. Commit the scaffolded `package.json` and
lockfile; the peer ranges pin the compatible docaf/Angular line, and the allowlist entry pins
which package version the build loads.

## Diagnostics

| Code | Meaning |
| --- | --- |
| `DOCAF_PLUGIN_SPEC_INVALID` | allowlist entry is not a valid npm name or path |
| `DOCAF_PLUGIN_PACKAGE_NOT_FOUND` | package/path is not installed or does not exist |
| `DOCAF_PLUGIN_MANIFEST_INVALID` / `DOCAF_PLUGIN_MANIFEST_UNREADABLE` | missing/invalid `decaf.plugin` manifest |
| `DOCAF_PLUGIN_ENTRY_MISSING` / `DOCAF_PLUGIN_ENTRY_INVALID` | entry is missing or escapes the package |
| `DOCAF_PLUGIN_PEER_MISMATCH` | declared Angular/plugin-API peer range excludes the host version |
| `DOCAF_PLUGIN_DUPLICATE_ID` | two allowlisted packages declare the same plugin id |
| `DOCAF_PLUGIN_LOAD_FAILED` / `DOCAF_PLUGIN_SETUP_FAILED` | the entry could not be imported or its setup threw |
| `DOCAF_PLUGIN_ASSET_INVALID` / `DOCAF_PLUGIN_ASSET_MISSING` | a theme/locale asset is insecure, escapes the package, or is missing |
| `DOCAF_PLUGIN_SCAFFOLD_*` | scaffolder input/target problems (invalid id or capability, non-empty target) |
