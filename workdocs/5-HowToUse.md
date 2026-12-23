### How to Use

`@decaf-ts/docaf` is used in three ways: from the CLI, from a container image, or as a
library. The same configuration drives all three, so a project can switch between them
without changing its sources.

#### Requirements

- Node.js `^20.19.0 || ^22.12.0 || >=24.0.0` (the Angular CLI 21 toolchain range) and npm >= 10.
- `@decaf-ts/docaf`, installed **in the project**. It ships a direct `docaf` binary and is
  also discovered as a `cli-module` when `@decaf-ts/cli` is installed. Use `docaf build ...`
  directly, or install `@decaf-ts/cli` and use `decaf docs build ...`. No `npm link` is
  required or supported.
- A `tsconfig.json` covering the sources you want to document.
- Docker only if you use the container image.

#### Quick start

Install the generator in the project whose sources you want to document:

```bash
npm install --save-dev @decaf-ts/docaf
# optional: also use the shared decaf CLI host
npm install --save-dev @decaf-ts/cli
```

Every option is a CLI argument - there is no configuration file. The only package.json
setting is the optional `docaf.plugins` plugin allowlist (or pass `--plugin`). Validate
the source selection, take a target-independent snapshot, and build the site:

```bash
npx docaf init --tsconfig ./tsconfig.json --include "src/**/*.ts"
npx docaf snapshot --tsconfig ./tsconfig.json --include "src/**/*.ts"
npx docaf build --tsconfig ./tsconfig.json --include "src/**/*.ts" \
  --output ./docs --base-href ./

# equivalent when @decaf-ts/cli is installed
npx decaf docs build --tsconfig ./tsconfig.json --include "src/**/*.ts" \
  --output ./docs --base-href ./
```

`docaf init` (or `decaf docs init`) validates the source selection and creates the snapshot
directory; it never writes a config file.

#### CLI reference

```bash
docaf init [options]
docaf snapshot [options]
docaf build [options]
docaf plugin create <id> [options]
docaf plugin list [options]

# same commands through the decaf CLI host
decaf docs init [options]
decaf docs snapshot [options]
decaf docs build [options]
decaf docs plugin create <id> [options]
decaf docs plugin list [options]
```

| Command | What it does |
| --- | --- |
| `init` | Validates the source selection and creates the snapshot directory. It never writes a config file. |
| `snapshot` | Extracts the sources, publishes the documentation, and writes `.decaf-docs/snapshot.json` plus `.decaf-docs/build-cache.json`. No renderer runs. |
| `build` | Takes (or reuses) a snapshot, then builds the selected renderer targets. |
| `plugin create <id>` | Scaffolds an installable docaf plugin package (`--allowlist` adds it to `docaf.plugins`); see [PLUGIN-AUTHORING.md](./PLUGIN-AUTHORING.md). |
| `plugin list` | Prints the effective plugin allowlist with resolved ids/versions. |

`init`, `snapshot`, and `build` accept the same source and target options (the plugin
commands take their own options documented in [CLI.md](./CLI.md) and
[PLUGIN-AUTHORING.md](./PLUGIN-AUTHORING.md)):

- `--tsconfig <path>` - `tsconfig.json` for the documented sources (default `./tsconfig.json`).
- `--include <patterns...>` - source include globs, space or comma separated (default `src/**/*.ts`).
- `--exclude <patterns...>` - source exclude globs (default `**/*.spec.ts **/*.test.ts **/*.d.ts`).
- `--project-name <name>` / `--project-version <version>` - project metadata (defaults from `package.json`).
- `--include-private` - include private declarations.
- `--snapshot-dir <path>` / `--snapshot-file <name>` - snapshot location (defaults `.decaf-docs/snapshot.json`).
- `--renderer <renderer>` - target renderer (default and only supported value: `angular`).
- `--output <path>` - target output directory (default `./dist/docs-angular`).
- `--base-href <href>` - base href emitted in `index.html` (default `./`).
- `--configuration <mode>` - Angular build configuration, `production` or `development` (default `production`).
- `--routing <strategy>` - routing strategy (default and only supported value: `hash`).
- `--targets <list>` - restricts `build` to the listed renderers (comma or space separated).
- `--storybook-url <https-url>` / `--storybook-allow <origins...>` - hosted Storybook base URL and explicit `@story-iframe` origin allowlist (both `https`).
- `--storybook-base-path <path>` - Story URL prefix for Storybook iframes, independent of `--base-href` (defaults to `<base-href>/storybook`).
- `--logo <path-or-url>`, `--title <text>`, `--nav-link <label=url...>`, `--tracking-code <html>`, `--static-files <paths...>`, `--css <paths...>` - site customization and theming.
- `--tutorials <paths...>` - Markdown/JSON tutorial files or directories (directories are read recursively; Markdown front matter supports `name`, `title`, `description`, `parent`, and `order`).
- `--plugin <spec>` / `--plugin-config <json>` - explicit plugin allowlist entry (repeatable, `!` disables a default) and JSON props passed to each plugin `setup`.
- `--plugins`, `--extractors`, `--theme`, `--layout` - TDS-compatibility values; see [CLI.md](./CLI.md).

Each target builds in a staging directory and is moved into its output directory only
after the build succeeds. A failed build leaves the previous output untouched. The
snapshot is written once and renderers cannot modify it.

Run commands from the project root (the directory containing `tsconfig.json`). Relative
`--tsconfig`, `--snapshot-dir`, and `--output` paths resolve from the current directory.

The full flag list, configuration schema, defaults, caching rules, and `DOCAF_*`
diagnostics are in [CLI.md](./CLI.md).

#### CLI options (no config file)

There is no `decafdocs.config.*` file and the CLI never looks for one. Every setting is a
CLI argument; omitted arguments use the defaults in [CLI.md](./CLI.md). This repository runs
the self-hosted build entirely from arguments with its own direct binary:

```bash
node ./bin/docaf.mjs build --tsconfig ./tsconfig.json --include "src/**/*.ts" \
  --exclude "**/*.spec.ts" "**/*.test.ts" "**/*.d.ts" \
  --renderer angular --output ./docs --base-href ./ --configuration production
```

The emitted site uses hash routing and relative asset URLs (`--base-href ./`), so
`./docs/index.html` can be opened directly from disk (`file://`) as well as served over
HTTP from any subpath. Every page is a prebuilt `<route>/index.html`; each page loads the
compact `assets/docs/pages.js`, `assets/docs/search.js`, and `assets/docs/navigation.js`
classic-script payloads, and the runtime bulk-hydrates only the page index. Per-route layout
payloads under `assets/docs/layouts/` are loaded on demand, so the generated pages never
load `assets/docs/snapshot.js` or `snapshot.json`. Use `--base-href /` only when the site is
always served from the domain root.

#### Site customization and Storybook

The BetterDocs customization keys map to CLI flags: `--project-name` (`name`), `--logo`,
`--title`, `--nav-link "Label=URL"` (`navLinks`), `--tracking-code`, `--static-files`, and
`--css`. `--css` copies local stylesheets (or accepts `https` URLs) and links them after the
built-in stylesheet, so a theme file can override the `--docs-*` design tokens and any
component selector. The generated site also ships four themes (`light`, `dark`, `solar`,
`contrast`) selectable in the header and documented on its built-in `/theming` page;
plugin themes and panels are covered in the
[plugin authoring guide](./PLUGIN-AUTHORING.md). The generated footer has no generator credit, so `hideGenerator` needs no
flag, and search is always generated. The footer also shows one slogan chosen at build time:
docaf reads `workdocs/assets/slogans.json` from the documented repository, falls back to the
installed `@decaf-ts/*` package slogans, and finally to the decaf CLI fallback.

`@story <path>` / `@story-export <name>` on an `@component` class adds a Storybook
preview. The default `npm run docs` / `npm run docs:decaf` scripts build Storybook first and
the target copies `storybook-static/` into `<base-href>/storybook`, so stories render live
from the default build; `--storybook-base-path` overrides that prefix independently of
`--base-href`. Set `--storybook-url https://...` for a hosted catalog, or use
`@story-iframe https://...` with an origin allowed by `--storybook-allow`; hosted and
explicit URLs must be `https`. The iframe is sandboxed, lazy-loaded, and shows loading,
error, and "URL not configured" states. Real story ids are read from an auto-detected
`.storybook/story-id-map.json` (generated from `storybook-static/index.json`); the map shape,
the static Storybook `noEmit:false` / `preview-head.html` requirements, and the prefix
options are in the [Storybook guide](./workdocs/6d-Storybook.md). The full
mapping is in the [BetterDocs compatibility guide](./workdocs/6a-BetterDocsCompatibility.md); CLI,
diagnostics, snapshot, and renderer details are in the [docaf extras guide](./workdocs/6b-DocafExtras.md);
the region-by-region UI comparison is in the [UI and feature parity guide](./workdocs/6c-UiParity.md).

#### Generated site architecture (Angular renderer)

With `--renderer angular` the build emits a standalone static app assembled from dedicated
standalone Angular components - one per BetterDocs block (site layout, header, footer,
sidebar, navigation tree, breadcrumbs, table of contents, symbol header, signature,
members, parameters, returns, examples, source, code, text, search, preview, tutorial, and
the page hosts) - shipped with `@decaf-ts/docaf/for-angular` under
`src/for-angular/components/`. A route is resolved by the docs page host through
`DocsPageService` at build time, which returns the page's nested layout graph; each semantic
section is then drawn by the matching component. The generated page is real HTML before any
script runs. In the browser, `DocsAngularRuntime.resolveLayout` loads the compact per-route
layout payload under `assets/docs/layouts/`, merges the separate search and navigation
payloads, and hydrates only the page index into the RAM adapter; the full snapshot is used
only by tooling consumers. See the [docaf extras guide](./workdocs/6b-DocafExtras.md) for the
full runtime contract.

The components and layouts register themselves with the Decaf rendering engine under
semantic tags (for example `docs.text`, `docs.code`, `docs.members`) via
`AngularDocsRendererAdapter`, so the same tags stay portable across renderer targets.
Component previews referenced by the snapshot are wired through a generated preview
registry injected under the `DOCS_ANGULAR_PREVIEWS` token and rendered by the same
component set. Markdown prose (descriptions, `@load` content, and tutorials) is rendered
natively; fenced `mermaid` blocks and `@mermaid` tags are hydrated by the bundled Mermaid
runtime through `DocsMermaidDirective`, with theme-aware SVG rendering and a
source-plus-error fallback.

#### Docker

The published image is `ghcr.io/decaf-ts/docaf`. Build it locally with:

```bash
docker build -t ghcr.io/decaf-ts/docaf:latest .
```

When the build must reach a private npm registry, pass the token as a BuildKit secret so
it never lands in an image layer. Never use `--build-arg` for credentials:

```bash
DOCKER_BUILDKIT=1 docker build \
  --secret id=TOKEN,env=NPM_TOKEN \
  -t ghcr.io/decaf-ts/docaf:latest .
```

The mount contract is fixed: `/workspace` holds the project and **must be writable**
(docaf writes `.decaf-docs/snapshot.json` and `.decaf-docs/build-cache.json` under the
project root), while `/output` receives generated sites. Keep output out of the source
tree:

```bash
mkdir -p dist/docs
docker run --rm \
  -v "$PWD:/workspace" \
  -v "$PWD/dist:/output" \
  ghcr.io/decaf-ts/docaf:latest \
  build --tsconfig /workspace/tsconfig.json --include "src/**/*.ts" \
  --output /output/docs --base-href ./
```

The entrypoint is already `decaf docs`, so the first argument is the subcommand. The
image runs as the non-root `node` user; use `--user "$(id -u):$(id -g)" -e HOME=/tmp`
when the mounted output is owned by your host user.

The repository ships `bin/docker-smoke.sh`, which builds the image, runs a real
`decaf docs build` against a throwaway project, and asserts the rendered site and
snapshot in the output mount:

```bash
bin/docker-smoke.sh
```

The image also links the package's direct `docaf` binary, so
`docker run --entrypoint docaf <image> build ...` works alongside the default
`build ...` after the `decaf docs` entrypoint. The self-contained
`docs` and `docs-site` stages build this repository's own site without a mounted project:

```bash
docker build --target docs-site -t ghcr.io/decaf-ts/docaf-docs:local .
docker run --rm -p 8080:80 ghcr.io/decaf-ts/docaf-docs:local
```

Image build, registry-token handling, mount permissions, smoke-test variables, CI
publishing, and the CSP/hosting recommendation are covered in [DOCKER.md](./DOCKER.md).

#### CI image publishing

`.github/workflows/docker-publish.yml` is a thin caller of the shared
`decaf-ts/reusable-actions` Docker workflow. It runs on `release: published` and on
`workflow_dispatch`, and publishes:

- `ghcr.io/decaf-ts/docaf:<version>` from `package.json` at the released commit;
- `ghcr.io/decaf-ts/docaf:latest` as the floating tag.

Release builds reuse the release pipeline's gates. Manual dispatch defaults to running
`build:prod`, `test:all`, and a Trivy scan before the image build; untick
`run-build-test` or `run-trivy-scan` to build the image only. Other inputs include
`version-tag`, `push`, `platforms`, `no-cache`, `registries`, and `registry-user`.
The full input table is in [DOCKER.md](./DOCKER.md).

Registry login uses `REGISTRY_TOKEN`, falling back to `GH_PAT` and then `GH_TOKEN`; the
token must belong to the configured `registry-user` and have package-write permission
(`write:packages` for GHCR). `NPM_TOKEN` is optional and is passed to the build as the
BuildKit `TOKEN` secret for private npm mirrors. The workflow passes `secrets: inherit`
and contains no credential literals.

#### Development

Requires the same Node.js and npm versions. From a checkout of this repository:

```bash
npm ci                 # reproducible install from package-lock.json
npm run build          # development build into lib/ and dist/
npm run build:prod     # production build
npm run lint           # ESLint
npm run test:all       # full Jest suite
npm run test:e2e       # build, then run the Playwright end-to-end suite
npm run test:parity    # parity checks against the recorded BetterDocs baseline
npm run test:docker    # build the image and run bin/docker-smoke.sh end to end
npm run coverage       # full suite with coverage and reports
npm run build-storybook # static Storybook catalog in storybook-static/
npm run docs           # README + Storybook + build + self-hosted API docs
```

The individual unit, integration, distribution, circular-dependency, and release
scripts, the project layout, and the shared-workspace rules are documented in the
[developer guide](./workdocs/tutorials/For%20Developers.md).

#### How this repository documents itself

Documentation sources are Markdown under `workdocs/` and JSDoc comments in `src/`; every
build setting is passed as a CLI argument:

```bash
npm run readme          # compose README.md from workdocs/ with markdown-include
npm run build-storybook # static catalog so @story previews render in the default build
npm run docs            # readme + storybook + build + decaf docs build --output ./docs --base-href ./
```

`npm run docs` writes the portable snapshot to `.decaf-docs/snapshot.json`, the prebuilt
per-page site and compact payloads to `docs/`. `README.md` is generated: edit `workdocs/` and regenerate it
instead of editing it by hand. The authoring rules are in the
[documentation guide](./workdocs/tutorials/Documentation.md).

#### Troubleshooting

- `DOCAF_CONFIG_TSCONFIG_MISSING` — the `--tsconfig` path does not exist.
- `DOCAF_NO_SOURCES` — no files matched `--include`.
- `DOCAF_CONFIG_SOURCE` — `--include`/`--exclude` is malformed.
- `DOCAF_CLI_SELECTION_CONFLICT` — `--renderer` and `--targets` were used together.
- `DOCAF_RENDERER_UNSUPPORTED` — the requested renderer is not implemented.
- `DOCAF_TARGET_NOT_CONFIGURED` — the renderer is supported but absent from `targets`.

Errors exit with status 1. See [CLI.md](./CLI.md) for the complete diagnostic list.
