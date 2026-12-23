### Storybook

The Angular renderer's components ship a colocated [Storybook](https://storybook.js.org/)
catalog. Every component under `src/for-angular/` (including the plugin components and the
page host) has a `*.stories.ts` CSF file beside it; directives such as `DocsMermaidDirective`
are not story components. The `@story <relative path>` / `@story-export <name>` doclet tags on a component point at
those files (`@story-export` defaults to `Default`) so a generated API page can embed the
matching story. The full `@story` pipeline and the `--storybook-url` / `--storybook-allow`
build flags are covered in [docaf Extras](./workdocs/6b-DocafExtras.md).

`@storybook/angular` and `storybook` are devDependencies, so a reproducible `npm ci` installs
them. The Angular CLI targets live in `angular.json` under the `docaf-storybook` project and
the configuration in `.storybook/`:

```bash
npm ci                  # install devDependencies, including Storybook
npm run storybook       # local dev server at http://localhost:6006
npm run build-storybook # static site in storybook-static/
```

`npm run storybook` runs `ng run docaf-storybook:start-storybook`; `npm run build-storybook`
runs `ng run docaf-storybook:storybook` and writes a static site to `storybook-static/`
(git-ignored).

#### Story id map

Storybook derives each story's id from its title and export (for example
`components-docsbrandcomponent--default`), which docaf cannot always reproduce from the source
path. When `.storybook/story-id-map.json` exists under the project root, docaf auto-detects it
(no flag is required) and resolves `@story` previews through it. The file is generated from
the static build's `storybook-static/index.json` and keys every story by its source-relative
file path and export:

```json
{
  "generatedFrom": "storybook-static/index.json",
  "storyCount": 54,
  "titles": 37,
  "map": {
    "for-angular/components/docs-brand/docs-brand.stories.ts#Default": {
      "id": "components-docsbrandcomponent--default",
      "title": "Components/DocsBrandComponent",
      "name": "Default"
    }
  }
}
```

The key is `<story file relative to the documented source root>#<Export>`, using forward
slashes. Only `id` is required; `title` and `name` are informational. The resolver also
accepts a flat `{ "<file>#<Export>": "<id>" }` object, and an entry value may be either the id
string or an object carrying an `id`. When a `@story` file and export have no entry, docaf
falls back to the derived id
`<kebab(file-basename-without-.stories)>--<kebab(export)>`. Regenerate the map whenever story
titles or exports change; a stale or missing entry silently falls back to the derived id.

#### Live previews and static Storybook

The default `npm run docs` / `npm run docs:decaf` scripts run `npm run build-storybook`
before the docaf build. When `storybook-static/` exists, the Angular target copies it into
`<base-href>/storybook` (for the default `--base-href ./` that is `docs/storybook/`) and
rewrites each `@story` preview that has no hosted URL to the relative
`iframe.html?id=<storyId>&viewMode=story` URL. Stories therefore render live in the default
build over `file://` and over HTTP from any subpath, with no hosted Storybook and no
`--storybook-url` required. If you invoke `docaf build` directly, run
`npm run build-storybook` first so the catalog exists.

Override the prefix with `--storybook-base-path`:

```bash
decaf docs build \
  --base-href /manual/ \
  --storybook-base-path /stories
```

The value may be a relative path (`storybook`), a rooted path (`/stories`), or an `https`
URL, and is independent of `--base-href`. A relative or rooted path is used verbatim as the
story URL prefix and the target copies `storybook-static/` there; an `https` URL points at a
remote catalog and is not copied. The default remains `<base-href>/storybook`, so existing
builds keep working unchanged.

With `--storybook-url <https-url>`, every `@story` preview that does not declare an explicit
`@story-iframe` instead gets `${url}/iframe.html?id=<storyId>`, where `<storyId>` is the
mapped id (or the derived fallback). An explicit `@story-iframe` keeps its own URL and still
has to pass the `--storybook-allow` origin check. `--storybook-url`, `--storybook-allow`, and
explicit `@story-iframe` URLs must use `https` because they cross an origin boundary; the
default relative catalog does not.

Because the iframe is sandboxed to an opaque origin, storybook module and stylesheet loads
are cross-origin. A same-origin self-hosted catalog must therefore still send
`Access-Control-Allow-Origin` for the storybook assets; GitHub Pages and the bundled
`docs-site` nginx config do this.

#### Static build requirements

Two settings are required for the Angular stories to render in a static Storybook:

- `tsconfig.storybook.json` must set `"noEmit": false`. Angular's Storybook webpack builder
  reads the emitted modules; with `noEmit` inherited from the base config it emits empty
  story modules and the catalog stays blank.
- `.storybook/preview-head.html` must install a minimal `globalThis.process` shim before the
  preview modules evaluate:

  ```html
  <script>
    window.process = window.process || { env: { NODE_ENV: "development" }, browser: true };
  </script>
  ```

  The Decaf packages read `process.env` when their browser-detection heuristic is not met, so
  without the shim the preview bundle throws while loading.

`DocsStorybookComponent` caches the `SafeResourceUrl` it derives from the preview URL and only
re-sanitizes when the URL changes, so Angular change detection does not reload the iframe on
every cycle.
