### Storybook

The Angular renderer's components ship a colocated [Storybook](https://storybook.js.org/)
catalog. Every component under `src/for-angular/` has a `*.stories.ts` CSF file beside it,
and the `@story <relative path>` / `@story-export <name>` doclet tags on a component point at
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

With `--storybook-url <https-url>`, every `@story` preview that does not declare an explicit
`@story-iframe` gets the iframe `${url}/iframe.html?id=<storyId>`, where `<storyId>` is the
mapped id (or the derived fallback). An explicit `@story-iframe` keeps its own URL and still
has to pass the `--storybook-allow` origin check.

The rendered docs runtime accepts only `https` iframe URLs. To see live stories from a local
build, serve the generated docs site and the static Storybook from one HTTPS origin, and
build the docs with that origin as `--storybook-url`. The iframe then loads
`https://<host>/storybook-static/iframe.html?id=<storyId>` inside `docs/`; because both are
served from the same origin its allowlist entry is already present. Opening the docs over
plain `http`, or pointing `--storybook-url` at a non-`https` host, leaves every preview in the
"Storybook URL is not configured" state.

Build the static catalog first, then run the self-hosted docs build (the build in
[How to use](./workdocs/5-HowToUse.md)) with `--storybook-url https://<host>` added, and
serve the repository root so `/docs/` and `/storybook-static/` share the HTTPS origin.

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
