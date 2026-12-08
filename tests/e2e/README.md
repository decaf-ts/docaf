# Static app end-to-end suite

`docs-angular-static-app.e2e.ts` builds the vertical-slice and native-preview
documentation apps, serves the compiled output from a throwaway static server,
and drives them with Playwright. `docs-plugin-bundling.e2e.ts` builds a
documentation app with the build-time plugin fixture and verifies the served
and `file://` panel/page render. Both are separate from `test:all` because they
need a browser and a production-like Angular build.

## Prerequisites

- Node.js 22.6+ (the suite is executed with `--experimental-strip-types`).
- `npm install` in this package (installs the `playwright` and
  `@axe-core/playwright` devDependencies).
- A Chromium build matching the installed Playwright version:

```bash
npx playwright install chromium
# On a bare Linux image that lacks shared libraries:
npx playwright install --with-deps chromium
```

Browsers are cached under `~/.cache/ms-playwright`, so the install step is
one-time per machine/Playwright version.

## Run

```bash
npm run test:e2e
```

The script runs `npm run build` first because the suites import the compiled
`lib/esm` output, then runs the static-app suite followed by the plugin
bundling suite. Results are written to `tmp/e2e-artifacts/e2e-results.json`;
build output stays under `tmp/e2e-angular-docs-*`.

`PLAYWRIGHT_ROOT` remains supported for environments that keep Playwright
outside this package: point it at a directory containing `package.json` and a
`playwright` install. Without it, the suite resolves the local devDependency.

## Coverage

The suite covers the TDS §18.6 flows: class/interface/component navigation,
search, browser reload/rehydration, static routing and asset URLs, preview
input updates and observed events, graceful unknown/broken previews, and the
native Angular preview. Accessibility assertions (§21.5) use
`@axe-core/playwright` against the rendered class and component pages.

## Build-time plugin bundling

`docs-plugin-bundling.e2e.ts` builds the
`tests/fixtures/plugins/angular-panel-plugin` fixture through the real
`docaf build` CLI, then checks the served and `file://` output: the plugin
panel DOM and plugin page render with no `.docs-contribution-failed` fallback
and no JIT/console errors, and `index.html` loads `main.js`, the snapshot/i18n
data scripts and `file-protocol-shim.js` with no `type="module"` script.

The fixture is a TypeScript-source Angular component plugin (`index.ts` with
`@Component` decorators). The generated app is AOT and does not ship the JIT
compiler, so the plugin entry is included in the generated `tsconfig.app.json`
and AOT-compiled; the build-time host transpiles the `.ts` entry only to read
its metadata and run `setup`. Run it directly:

```bash
npm run build:lib
node --experimental-strip-types tests/e2e/docs-plugin-bundling.e2e.ts
```

It is wired into `npm run test:e2e` alongside the static-app suite.

## Plugin scaffold smoke

`docs-plugin-scaffold.e2e.ts` exercises the installable-plugin story end to
end: it scaffolds `acme-panel` through the real `docaf plugin create
--allowlist` CLI into a throwaway consumer project under `docaf/tmp/` (so the
plugin's Angular/Decaf peers resolve from `docaf/node_modules`), symlinks the
package into the consumer's `node_modules`, confirms `docaf plugin list`
resolves the explicit allowlist, then runs a production `docaf build` and
drives the served and `file://` output with Playwright. It asserts the
scaffolded panel, page, theme, locale namespace and generator contribution are
present and render with no `.docs-contribution-failed` fallback and no
JIT/console errors.

The consumer lives under `docaf/tmp/` because it is gitignored and inherits
module resolution from this package's `node_modules`. Run it directly:

```bash
npm run build:lib
node --experimental-strip-types tests/e2e/docs-plugin-scaffold.e2e.ts
```
