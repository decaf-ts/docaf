import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readConfig, type JsdocOpts } from "./config";
import { translateJsdocConfig } from "./translate";

let packageRoot: string | undefined;

/**
 * Called by the thin CommonJS loader (`jsdoc/publish.js`) so the compiled shim
 * knows where `bin/docaf.mjs` lives regardless of how deep `lib/cjs` is.
 */
export function setPackageRoot(root: string): void {
  packageRoot = root;
}

function isFile(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function packageRootCandidates(): string[] {
  const candidates: string[] = [];
  const add = (value: string | undefined): void => {
    if (value) candidates.push(value);
  };

  add(packageRoot);
  add(process.env.DOCAF_PACKAGE_ROOT);

  try {
    const requireFromCwd = createRequire(
      path.join(process.cwd(), "__docaf_jsdoc_require__.cjs")
    );
    const main = requireFromCwd.resolve("@decaf-ts/docaf");
    add(path.resolve(path.dirname(main), "..", ".."));
  } catch {
    /* package not resolvable from cwd; keep trying the other candidates */
  }

  add(process.cwd());
  return candidates;
}

/**
 * Locates the docaf CLI entry point (`bin/docaf.mjs`) that the shim delegates
 * to. The loader normally provides the package root; the fallbacks keep direct
 * programmatic use of the compiled artifact working too.
 */
export function resolveDocafBin(): string {
  for (const root of packageRootCandidates()) {
    const candidate = path.join(root, "bin", "docaf.mjs");
    if (isFile(candidate)) return candidate;
  }
  throw new Error(
    "[docaf jsdoc] unable to locate bin/docaf.mjs; set DOCAF_PACKAGE_ROOT to the @decaf-ts/docaf install directory"
  );
}

/**
 * JSDoc template entry point. Reads the config JSDoc already parsed (or the
 * file passed with `-c`), translates it to `docaf build` flags, and runs the
 * docaf CLI. A non-zero docaf exit is surfaced as an error so `jsdoc` exits
 * non-zero as well.
 */
export function publish(_data: unknown, opts?: JsdocOpts): void {
  const conf = readConfig(opts);
  const args = translateJsdocConfig({ conf, opts, cwd: process.cwd() });
  // Test/diagnostic hook: print the translated command instead of running the
  // full build.
  if (process.env.DOCAF_JSDOC_DRY_RUN === "1") {
    process.stdout.write(`${JSON.stringify(args)}\n`);
    return;
  }
  const bin = resolveDocafBin();
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd: process.cwd(),
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.exitCode = typeof result.status === "number" ? result.status : 1;
    throw new Error(`docaf build failed with exit code ${result.status}`);
  }
}
