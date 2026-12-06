# Documentation CLI

`@decaf-ts/docaf` ships a direct `docaf` command and a `decaf docs` command that extract TypeScript sources, publish the target-independent documentation snapshot, and build renderer output from that snapshot.

## Requirements

- Node.js >= 20 and npm >= 10
- `@decaf-ts/docaf` installed in the project (provides the `docaf` binary and the `cli-module`)
- Optional: `@decaf-ts/cli` installed globally or in the project (it discovers the `cli-module` and exposes the same commands as `decaf docs`)
- A `tsconfig.json` for the documented sources

The Angular renderer toolchain (`@angular/cli`, `@angular/build`, `@angular/compiler-cli`) is installed with `@decaf-ts/docaf`.

## Commands

Run the commands from the package root (the directory containing `tsconfig.json`). Every
setting is a CLI argument; the CLI never reads or discovers a configuration file. The direct
binary and the decaf CLI host are equivalent:

```bash
docaf init          # validate the source selection and prepare the snapshot directory
docaf snapshot      # extract + publish + write the snapshot
docaf build         # snapshot, then build the selected renderer targets

decaf docs init     # same commands through @decaf-ts/cli
decaf docs snapshot
decaf docs build
```

### JSDoc `-t` compatibility

The CLI itself never reads a configuration file. For migration, the package root also ships
a `publish.js` shim:

```bash
npx jsdoc -c ./workdocs/jsdocs.json -t ./node_modules/@decaf-ts/docaf
```

The shim reads the existing jsdoc config, maps `source`, `opts`, and
`templates["better-docs"]` onto the options below, and runs the equivalent of
`docaf build`. JSDoc doclets are ignored; `docaf build` / `decaf docs build` remain the
canonical path.

### Options

All three subcommands accept the same source and target options.

| Option | Default | Purpose |
| --- | --- | --- |
| `--tsconfig <path>` | `./tsconfig.json` | tsconfig used to compile the documented sources |
| `--include <patterns...>` | `src/**/*.ts` | source include globs (space or comma separated) |
| `--exclude <patterns...>` | `**/*.spec.ts **/*.test.ts **/*.d.ts` | source exclude globs |
| `--project-name <name>` | `package.json` `name`, else the directory name | project name |
| `--project-version <version>` | `package.json` `version` (`"auto"` resolves the same way) | project version |
| `--include-private` | off | include private declarations |
| `--snapshot-dir <path>` | `./.decaf-docs` | snapshot directory |
| `--snapshot-file <name>` | `snapshot.json` | snapshot file name |
| `--renderer <renderer>` | `angular` | target renderer |
| `--output <path>` | `./dist/docs-angular` | target output directory |
| `--base-href <href>` | `./` | base href emitted in `index.html` |
| `--configuration <mode>` | `production` | Angular build configuration |
| `--routing <strategy>` | `hash` | routing strategy (only `hash` is supported) |
| `--targets <list>` | all targets | `build` only: restrict the build to these renderers |
| `--plugins <names...>` | built-in set | TDS-compatible plugin names (compatibility only) |
| `--extractors <names...>` | `angular` | component extractors |
| `--theme <name>` | docs stylesheet | TDS-compatible theme name (compatibility only) |
| `--layout <mappings...>` | snapshot layouts | TDS-compatible layout mappings (compatibility only) |
| `--storybook-url <https-url>` | none | Hosted Storybook base URL used to compose `iframe.html?id=<storyId>` preview URLs |
| `--storybook-allow <origins...>` | none | Allowed `https` origins for explicit `@story-iframe` URLs |
| `--logo <path-or-url>` | none | Logo image path or URL consumed by the renderer |
| `--title <text>` | project name | Site/HTML title override |
| `--nav-link <label=url...>` | none | Header navigation links; repeat the flag for more than one link |
| `--tracking-code <html>` | none | Snippet injected verbatim into the generated `index.html` head |
| `--static-files <paths...>` | none | Files or directories copied verbatim into the generated site root |
| `--css <paths...>` | none | Extra stylesheets copied into the site and applied after the built-in stylesheet |
| `--tutorials <paths...>` | none | Markdown/JSON tutorial files or directories; directories are read recursively |

`--renderer` and `--targets` are mutually exclusive when both are supplied.

### Site customization and Storybook

The customization flags map the BetterDocs `templates["better-docs"]` keys and `templates.default.staticFiles` onto the Angular target:

- `--project-name` sets the published project name;
- `--title` overrides the HTML title and header title;
- `--logo` copies a local image into the site root (or uses a URL) and exposes it through `__DOCAF_DOCS_CONFIG__`;
- `--nav-link "Label=URL"` adds header links, sorted by label;
- `--tracking-code` injects the snippet into `index.html`;
- `--static-files` copies files or directories into the public site root;
- `--css <paths...>` copies local stylesheets (or accepts `https` URLs) and links them after
  the built-in stylesheet, so they can override any design token or component rule.

The generated stylesheet is driven by `--docs-*` custom properties (colors, typography,
spacing, radii, code tokens, borders, and shadows). A theme file can override the tokens and
then any component selector:

```css
:root {
  --docs-accent: #b45309;
  --docs-accent-soft: #fff7ed;
  --docs-radius: 2px;
  --docs-font-body: "IBM Plex Sans", sans-serif;
  --docs-code-keyword: #c084fc;
}
```

There is no generator credit to hide, so `hideGenerator` needs no flag. Search is always
generated.

`@story` previews use the same component pipeline:

```bash
docaf build --storybook-url https://stories.example.com \
  --storybook-allow https://stories.example.com
```

Both Storybook values must be `https`. `--storybook-url` composes iframe URLs for stories that use `@story <path>`; `--storybook-allow` restricts explicit `@story-iframe` origins. The legacy `@storybook`, `@storybook-export`, and `@storybook-iframe` tags are accepted as aliases. See the [BetterDocs compatibility guide](./workdocs/6a-BetterDocsCompatibility.md) for the tag syntax and the [docaf extras guide](./workdocs/6b-DocafExtras.md) for the iframe security contract.

### Path arguments and trust

This is a single-user local developer tool. `--output`, `--tsconfig`, `--snapshot-dir`, and
`--snapshot-file` are resolved with the privileges of the operator running the command and are
not confined against path traversal; do not pass values derived from untrusted input to a docs
build.

### `decaf docs build`

```bash
decaf docs build --tsconfig ./tsconfig.json --include "src/**/*.ts" \
  --output ./docs --base-href ./
```

Extracts, publishes, and snapshots the documentation, then builds the selected renderer
target. Each target is built in a staging directory beside its output. Files are moved into
the output directory only after the build succeeds; a failed build leaves the previous
output untouched. The snapshot is written once and is never mutated by a renderer.

Set `--base-href ./` when the output must work when `index.html` is opened directly from
disk (`file://`) or when it is served from a subpath. The generated app uses hash routing,
relative asset URLs, and a classic script bundle; under `file://` it reads the snapshot from
`assets/docs/snapshot.js` and over HTTP it fetches `assets/docs/snapshot.json`. Use
`--base-href /` only for root-served HTTP deployments.

### `decaf docs snapshot`

```bash
decaf docs snapshot --tsconfig ./tsconfig.json --include "src/**/*.ts"
```

Extracts and publishes the documentation once and writes `.decaf-docs/snapshot.json` plus
`.decaf-docs/build-cache.json`. No renderer runs.

### `decaf docs init`

```bash
decaf docs init --tsconfig ./tsconfig.json --include "src/**/*.ts"
```

Validates the CLI-provided source selection, reports the resolved snapshot and output paths,
and creates the snapshot directory. It never writes a configuration file - subsequent runs
use the same CLI arguments.

## Docker

The container image runs the same commands as the npm package. Mount the project writable at
`/workspace` and point the target output at a separate `/output` mount:

```bash
docker run --rm \
  -v "$PWD:/workspace" \
  -v "$PWD/dist:/output" \
  ghcr.io/decaf-ts/docaf:latest \
  build --tsconfig /workspace/tsconfig.json --include "src/**/*.ts" \
  --output /output/docs --base-href ./
```

docaf writes its snapshot and build cache under the project root before targets run, so
`/workspace` cannot be mounted read-only; keep generated output out of the source tree by
writing targets to `/output` instead.

The image also links the package's direct `docaf` binary, so
`docker run --entrypoint docaf <image> build ...` works alongside the `decaf docs` entrypoint.
The self-contained `docs` and `docs-site` stages build this repository's own site without a
mounted project:

```bash
docker build --target docs-site -t decaf-ts/docaf-docs:local .
docker run --rm -p 8080:80 decaf-ts/docaf-docs:local
```

The image runs as the non-root `node` user, reads registry tokens through a BuildKit secret,
and ships `bin/docker-smoke.sh` for an end-to-end check. See [DOCKER.md](./DOCKER.md) for
image build, secret mounting, permission handling, the smoke script, and the CSP/hosting
recommendation.

## Supported values in this release

- Renderers: `angular`
- Component extractors: `angular`
- Plugins: `typescript`, `category`, `component`, `import-types`, `load`
- Built-in preview pipeline: native Angular component previews and `@story` previews
- Markdown: headings, lists, tables, code, links, and Mermaid diagrams (fenced blocks and `@mermaid` tags, bundled runtime)
- Tutorials: Markdown/JSON files or directories via `--tutorials` (pages, navigation group, search)
- Theming: `--css` stylesheets linked after the built-in design-token stylesheet
- Routing: `hash`
- Target configuration: `production` or `development`

`--plugins`, `--theme`, and `--layout` are accepted with a compatibility warning and use the
built-in behavior. Unknown plugin or extractor names are rejected. The `@story` plugin is
part of the built-in pipeline and has no separate `--plugins` name.

## Caching

Extraction and publishing are skipped when the source files, compiler options, project metadata, and publisher settings are unchanged. Target configuration changes do not invalidate extraction, so switching targets or renderer options reuses the existing snapshot. Customization flags are applied by the Angular target at build time. Storybook URL/origin flags feed extraction but are not part of the cache fingerprint; after changing them, delete `.decaf-docs/build-cache.json` (or change a source file) before rebuilding if you need previews regenerated.

## Diagnostics

Errors are reported as `DOCAF_*` codes and the command exits with status 1. Configuration and
selection codes:

- `DOCAF_CONFIG_SOURCE` / `DOCAF_CONFIG_TARGET_INVALID` — malformed include/exclude globs or
  target flags
- `DOCAF_CONFIG_TSCONFIG_MISSING` / `DOCAF_CONFIG_TSCONFIG_INVALID` — `--tsconfig` is absent
  or cannot be parsed
- `DOCAF_CONFIG_PLUGINS` / `DOCAF_PLUGIN_UNSUPPORTED` — malformed or unknown plugin names
- `DOCAF_CONFIG_EXTRACTORS` / `DOCAF_COMPONENT_EXTRACTOR_UNSUPPORTED` — malformed or unknown
  component extractors
- `DOCAF_CONFIG_STORAGE_UNSUPPORTED` / `DOCAF_CONFIG_SNAPSHOT_UNSUPPORTED` — unsupported storage
  adapter, snapshot format, or schema version
- `DOCAF_CONFIG_STORYBOOK` — `--storybook-url` or `--storybook-allow` is not a valid `https`
  URL/origin
- `DOCAF_CONFIG_CUSTOMIZATION` — `--logo`, `--title`, or a `--nav-link` value is invalid (links
  must be `label=url`)
- `DOCAF_CONFIG_TUTORIALS` — a `--tutorials` path is missing, outside the project root, has an
  unsupported extension, is malformed JSON, or defines a duplicate tutorial name
- `DOCAF_NO_SOURCES` / `DOCAF_SOURCE_MISSING` — no source files matched, or a selected file is
  missing
- `DOCAF_NO_TARGETS` — no target was selected for the build
- `DOCAF_RENDERER_UNSUPPORTED` — renderer is not implemented (REN-10)
- `DOCAF_TARGET_NOT_CONFIGURED` — selection matched no configured target
- `DOCAF_CLI_SELECTION_CONFLICT` — `--renderer` and `--targets` used together
- `DOCAF_SNAPSHOT_MUTATED` — a renderer modified the published snapshot
- `DOCAF_PACKAGE_ROOT` — the docaf package root could not be located; install it or set
  `DOCAF_PACKAGE_ROOT`

Extraction and publication codes:

- `DOCAF_TS_<n>` — a TypeScript diagnostic from the documented program
- `DOCAF_ANONYMOUS_DECLARATION` — a declaration has no name to document
- `DOCAF_IMPORT_TYPE_UNRESOLVED` — an `import("...")` type could not be resolved
- `DOCAF_COMPONENT_DECLARATION_MISSING` / `DOCAF_COMPONENT_EXTRACTION_EMPTY` — an `@component`
  doclet has no matching class, or the extractor produced nothing
- `DOCAF_COMPONENT_EXTRACTOR_MISSING` — no registered extractor supports the component
- `DOCAF_LOAD_MISSING` / `DOCAF_LOAD_TRAVERSAL` — a `@load` file is unreadable or escapes the
  allowed documentation root
- `DOCAF_STORYBOOK_PATH` / `DOCAF_STORYBOOK_TRAVERSAL` — a `@story` path is missing,
  absolute, or escapes the documented source root
- `DOCAF_STORYBOOK_MISSING` — the referenced story file does not exist
- `DOCAF_STORYBOOK_URL` — an explicit `@story-iframe` value is not an `https` URL
- `DOCAF_STORYBOOK_ORIGIN` — a `@story-iframe` origin is not allowed by
  `--storybook-allow` or `--storybook-url`
- `DOCAF_STORYBOOK_COMPONENT_MISSING` (warning) — `@story` was used on a class without an
  extracted `@component`

## Programmatic use

```ts
import { createDocsCommand } from "@decaf-ts/docaf/cli";

const command = createDocsCommand();
```

`@decaf-ts/docaf/cli` also exports `resolveDocsConfig`, `resolveDocsInputs`, `selectTargets`, and `DocsCliOrchestrator`.
