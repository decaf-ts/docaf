# docs-baseline generator

Developer tooling that produces the committed zero-plugin baseline under
`tests/fixtures/docs-baseline/`. It is not part of the package build, the
runtime dependency graph, or the published output.

- `generate.mjs` — builds the canonical snapshot from
  `tests/fixtures/vertical-slice/src`, builds the served (`baseHref: "/"`) and
  `file://` (`baseHref: "./"`) Angular docs apps with the released deps, loads
  each in headless Chromium at `/#/docs/classes/RamAdapter`, normalizes the
  `docs-root` DOM, and writes the snapshot, both DOM fixtures, and
  `baseline.json`. `--check` regenerates in memory and compares every artifact
  byte-for-byte, exiting non-zero on any difference.
- `normalize-dom.mjs` — deterministic DOM normalization (see its header).

## Usage

```bash
npm run build                # refresh lib/esm first
node scripts/baseline/generate.mjs
node scripts/baseline/generate.mjs --check
```

Outputs are documented in `tests/fixtures/docs-baseline/README.md`. The
snapshot identity is fixed (`d0-zero-plugin` / `d0-baseline`) so the baseline
is reproducible; do not add volatile host data to `baseline.json`.
