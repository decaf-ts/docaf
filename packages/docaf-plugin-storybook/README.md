# @decaf-ts/docaf-plugin-storybook

Optional docaf generator plugin that resolves BetterDocs `@story` / `@story-iframe` tags into
Storybook preview records on `@component` classes.

- **Plugin id:** `docaf-storybook`
- **Contribution:** E3 `generator`, phase `new-doclet`, order `300`
- **Default:** enabled through docaf's default allowlist
- **Manifest:** `decaf.plugin` (`apiVersion` 2, capabilities `generator` and `docs`)

## Usage

docaf prepends this package to the effective plugin allowlist, so a normal build resolves
`@story` tags with no extra configuration. It is an ordinary `decaf.plugin` package: docaf
resolves it explicitly, loads its `generator` contribution, and records it in the `plugins.json`
catalog. It is never auto-discovered from `node_modules`.

Story file paths are constrained to the documented source roots, and `@story-iframe` URLs must
use `https` on an allowed origin (`--storybook-url` / `--storybook-allow`).

## Disable

Disable only this plugin with a negated allowlist entry:

```json
{ "docaf": { "plugins": ["!@decaf-ts/docaf-plugin-storybook"] } }
```

or:

```bash
docaf build ... --plugin '!@decaf-ts/docaf-plugin-storybook'
```

Disabling it removes only the storybook preview contribution; `@component` extraction stays.
