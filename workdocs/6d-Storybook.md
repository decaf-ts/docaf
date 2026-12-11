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
(git-ignored). Story ids and titles are recorded in `.storybook/story-id-map.json`.
