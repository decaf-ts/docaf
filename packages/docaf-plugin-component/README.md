# @decaf-ts/docaf-plugin-component

Optional docaf generator plugin that extracts BetterDocs `@component` classes into component,
property, and event records.

- **Plugin id:** `docaf-component`
- **Contribution:** E3 `generator`, phase `new-doclet`, order `200`
- **Default:** enabled through docaf's default allowlist
- **Manifest:** `decaf.plugin` (`apiVersion` 2, capabilities `generator` and `docs`)

## Usage

docaf prepends this package to the effective plugin allowlist, so a normal build runs it with
no extra configuration. It is an ordinary `decaf.plugin` package: docaf resolves it explicitly,
loads its `generator` contribution, and records it in the `plugins.json` catalog. It is never
auto-discovered from `node_modules`.

## Disable

Disable only this plugin with a negated allowlist entry:

```json
{ "docaf": { "plugins": ["!@decaf-ts/docaf-plugin-component"] } }
```

or:

```bash
docaf build ... --plugin '!@decaf-ts/docaf-plugin-component'
```

Disabling it removes only the `@component` extraction contribution. `@story` previews then
have no extracted component to attach to and are skipped as well.
