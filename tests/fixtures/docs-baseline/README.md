# docaf zero-plugin baseline (D0)

Frozen baseline for the zero-plugin docaf build. D3 converts every layout
region to a slot/panel and must not change this rendered output; this
directory is what D3 diffs against.

## Artifacts

| Path | What it is | sha256 |
| --- | --- | --- |
| `snapshot.json` | Canonical `DocsSnapshotV1` from the vertical-slice fixture, fixed build id `d0-zero-plugin` / source revision `d0-baseline`. | `973de099d229131734e65a3409df89dfa78585ea0b10e4e953513d043c0bd6b6` |
| `dom/served-class.html` | Normalized `docs-root` DOM rendered from the served site (`baseHref: "/"`) at `/#/docs/classes/RamAdapter`. | `fafaf27c9da3aab67c2f77825f90f71d02dc4aa6c28546c352ad3305ece6342d` |
| `dom/file-class.html` | Same normalized `docs-root` DOM rendered by opening the `baseHref: "./"` build directly through `file://`. | `fafaf27c9da3aab67c2f77825f90f71d02dc4aa6c28546c352ad3305ece6342d` |
| `docs-plugin-v1.json` | Frozen `docs-plugin-v1` slot vocabulary (plan §4.2/§4.3) D2/D3 implement against. | — |
| `baseline.json` | Machine-readable metadata: source fixture, fixed build identity, snapshot/content/snapshot hashes, DOM paths + sha256, contract versions, and the `docs-plugin-v1` reference. | — |

The served and `file://` captures are byte-identical after normalization. The
normalizer (`scripts/baseline/normalize-dom.mjs`) strips Angular compilation
attributes (`_ngcontent-*`, `_nghost-*`, `ng-version`), removes HTML comments,
and renumbers the random `NgxPageDirective-*` renderer ids in document order.
Text and semantic attributes are preserved, so real DOM changes still diff.

## Snapshot identity

`snapshot.build.id` is the fixed id `d0-zero-plugin` and
`snapshot.build.sourceRevision` is `d0-baseline`, so the snapshot, its content
hash, and both DOM captures are reproducible run to run. `baseline.json`
records:

- `snapshot.contentHash` — `stableHash(stableStringify(snapshot.tables))`
  (`026b5a331a8d2a77`);
- `snapshot.snapshotHash` — `stableHash(stableStringify(snapshot))`
  (`46ca9aab1b27fca6`);
- `snapshot.sha256` — sha256 of the committed `snapshot.json` bytes.

## Source fixture

The baseline is generated from `tests/fixtures/vertical-slice/src` (the same
zero-plugin fixture the e2e suite uses). Fixed project identity:
`@fixture/vertical-slice@1.0.0`.

## Contract versions

Generated against the released shared contract pinned in `package.json`:
`@decaf-ts/ui-decorators@1.4.0`, `@decaf-ts/for-angular@1.2.1`.

## Regenerate / compare (D3)

```bash
npm run build
node scripts/baseline/generate.mjs          # rewrite artifacts in place
node scripts/baseline/generate.mjs --check  # exit 1 if anything differs
```

`--check` regenerates in memory and compares every artifact byte-for-byte
(`snapshot.json`, both DOM captures, `baseline.json`). D3 makes this the
zero-plugin baseline gate; `common/enforce-test-layout` applies to the
surrounding test suite owned by the Tester.
