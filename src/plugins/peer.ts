import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { DocsDiagnostic } from "../generator/diagnostics";
import type { DocsPluginPackage } from "./types";

/**
 * @description Installed versions of the host packages that docaf plugin peer ranges are checked against.
 * @summary Captures the resolved versions of `@angular/core`, `@decaf-ts/ui-decorators`, and
 * `@decaf-ts/integrations` bundled with a docaf installation. Each field is `undefined` when the
 * package cannot be resolved from the host, in which case the corresponding peer check is skipped.
 * Produced by {@link resolveHostPluginVersions} and consumed by {@link checkPluginPeers}.
 * @interface HostPluginVersions
 * @memberOf module:docaf
 */
export interface HostPluginVersions {
  /** Resolved version of `@angular/core` bundled with the host, if it could be discovered. */
  angular?: string;
  /** Resolved version of `@decaf-ts/ui-decorators` (the plugin API) bundled with the host, if it could be discovered. */
  uiDecorators?: string;
  /** Resolved version of `@decaf-ts/integrations` bundled with the host, if it could be discovered. */
  integrations?: string;
}

type Compare = (version: readonly number[]) => boolean;

const RANGE_TOKEN =
  /^(<=|>=|<|>|=|\^|~)?\s*v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function readJson(filePath: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function isWildcard(value: string | undefined): boolean {
  return value === "x" || value === "X" || value === "*" || typeof value === "undefined";
}

/**
 * @description Reads the peer dependency ranges declared by a docaf plugin package.
 * @summary Loads `<packageDir>/package.json` and returns its `peerDependencies` map, trimming each
 * value and keeping only string ranges with non-whitespace content. A missing or malformed
 * manifest, a non-object `peerDependencies` value, and empty ranges all yield an empty record
 * instead of throwing, so peer validation degrades to "nothing declared".
 * @function readPluginPeerDependencies
 * @param {string} packageDir - Absolute directory of the plugin package to inspect.
 * @returns {Record<string, string>} Map of peer package name to its declared version range.
 * @memberOf module:docaf
 */
export function readPluginPeerDependencies(
  packageDir: string
): Record<string, string> {
  const manifest = readJson(path.join(packageDir, "package.json"));
  const peers = manifest?.peerDependencies;
  if (peers === null || typeof peers !== "object" || Array.isArray(peers)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [name, range] of Object.entries(peers)) {
    if (typeof range === "string" && range.trim().length) {
      result[name] = range.trim();
    }
  }
  return result;
}

/**
 * @description Resolves the installed version of a package as seen from a starting directory.
 * @summary Resolves `<packageName>/package.json` through Node's `require` machinery rooted at
 * `<startDir>/package.json`, then falls back to the nearest `package.json` above the resolved
 * entry point and to Node's module resolution paths. The first candidate whose manifest exposes a
 * non-empty string `version` wins. Resolution failures are swallowed, so the function returns
 * `undefined` rather than throwing when the package is not installed.
 * @function resolveInstalledVersion
 * @param {string} startDir - Directory whose module graph is used as the resolution root.
 * @param {string} packageName - Name of the package whose version is wanted (for example `@angular/core`).
 * @returns {string | undefined} The installed version, or `undefined` when it cannot be resolved.
 * @memberOf module:docaf
 */
export function resolveInstalledVersion(
  startDir: string,
  packageName: string
): string | undefined {
  const requireFrom = createRequire(path.join(startDir, "package.json"));
  const candidates: string[] = [];
  try {
    candidates.push(requireFrom.resolve(`${packageName}/package.json`));
  } catch {
    // Exports maps may hide package.json; fall back to entry/root lookup.
  }
  try {
    let directory = path.dirname(requireFrom.resolve(packageName));
    for (;;) {
      const manifestPath = path.join(directory, "package.json");
      if (fs.existsSync(manifestPath)) {
        candidates.push(manifestPath);
        break;
      }
      const parent = path.dirname(directory);
      if (parent === directory) break;
      directory = parent;
    }
  } catch {
    // Entry point may be unresolvable outside its declared exports.
  }
  try {
    for (const directory of requireFrom.resolve.paths(packageName) ?? []) {
      candidates.push(path.join(directory, packageName, "package.json"));
    }
  } catch {
    // Ignore resolution-path discovery failures.
  }
  for (const candidate of candidates) {
    const version = readJson(candidate)?.version;
    if (typeof version === "string" && version.trim().length) {
      return version.trim();
    }
  }
  return undefined;
}

/**
 * @description Collects the installed versions of the host packages that docaf checks plugin peer ranges against.
 * @summary Resolves `@angular/core`, `@decaf-ts/ui-decorators`, and `@decaf-ts/integrations` from
 * the given package root using {@link resolveInstalledVersion}. Packages that cannot be resolved are
 * left `undefined` so {@link checkPluginPeers} skips the corresponding comparison instead of
 * reporting a false mismatch.
 * @function resolveHostPluginVersions
 * @param {string} packageRoot - Directory of the installed docaf package used as the resolution root.
 * @returns {HostPluginVersions} The installed host versions, with unresolved packages left undefined.
 * @memberOf module:docaf
 */
export function resolveHostPluginVersions(
  packageRoot: string
): HostPluginVersions {
  return {
    angular: resolveInstalledVersion(packageRoot, "@angular/core"),
    uiDecorators: resolveInstalledVersion(
      packageRoot,
      "@decaf-ts/ui-decorators"
    ),
    integrations: resolveInstalledVersion(
      packageRoot,
      "@decaf-ts/integrations"
    ),
  };
}

/**
 * @description Coerces a semver-like string into a numeric major/minor/patch tuple.
 * @summary Accepts an optional leading `v` and tolerates missing minor and patch components
 * (defaulting them to `0`); any trailing prerelease or build metadata is ignored. Returns
 * `undefined` when the string does not begin with a numeric major version.
 * @function toNumericVersion
 * @param {string} version - Version string to parse (for example `1.2.3`, `v2`, or `3.4`).
 * @returns {[number, number, number] | undefined} The parsed `[major, minor, patch]` tuple, or `undefined` when unparsable.
 * @memberOf module:docaf
 */
export function toNumericVersion(
  version: string
): [number, number, number] | undefined {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(version.trim());
  if (!match) return undefined;
  return [Number(match[1]), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

function compare(
  left: readonly number[],
  right: readonly number[]
): number {
  for (let index = 0; index < 3; index += 1) {
    const a = left[index] ?? 0;
    const b = right[index] ?? 0;
    if (a !== b) return a < b ? -1 : 1;
  }
  return 0;
}

function atLeast(bound: readonly number[]): Compare {
  return (version) => compare(version, bound) >= 0;
}

function above(bound: readonly number[]): Compare {
  return (version) => compare(version, bound) > 0;
}

function atMost(bound: readonly number[]): Compare {
  return (version) => compare(version, bound) <= 0;
}

function below(bound: readonly number[]): Compare {
  return (version) => compare(version, bound) < 0;
}

function rangeToken(token: string): Compare | undefined {
  const match = RANGE_TOKEN.exec(token.trim());
  if (!match) return undefined;
  const operator = match[1] ?? "=";
  const majorRaw = match[2];
  const minorRaw = match[3];
  const patchRaw = match[4];

  if (isWildcard(majorRaw)) {
    return operator === "=" || operator === ">=" || operator === "<="
      ? () => true
      : undefined;
  }
  const major = Number(majorRaw);
  const minor = isWildcard(minorRaw) ? undefined : Number(minorRaw);
  const patch =
    typeof minor === "undefined" || isWildcard(patchRaw)
      ? undefined
      : Number(patchRaw);

  switch (operator) {
    case "^": {
      const base: [number, number, number] = [major, minor ?? 0, patch ?? 0];
      const upper: [number, number, number] =
        major > 0
          ? [major + 1, 0, 0]
          : (minor ?? 0) > 0
            ? [0, (minor ?? 0) + 1, 0]
            : [0, 0, (patch ?? 0) + 1];
      const low = atLeast(base);
      const high = below(upper);
      return (version) => low(version) && high(version);
    }
    case "~": {
      if (typeof minor === "undefined") {
        const low = atLeast([major, 0, 0]);
        const high = below([major + 1, 0, 0]);
        return (version) => low(version) && high(version);
      }
      const low = atLeast([major, minor, patch ?? 0]);
      const high = below([major, minor + 1, 0]);
      return (version) => low(version) && high(version);
    }
    case ">=":
      return atLeast([major, minor ?? 0, patch ?? 0]);
    case ">":
      if (typeof patch !== "undefined") {
        return above([major, minor ?? 0, patch]);
      }
      if (typeof minor !== "undefined") {
        return atLeast([major, minor + 1, 0]);
      }
      return atLeast([major + 1, 0, 0]);
    case "<=":
      if (typeof patch !== "undefined") {
        return atMost([major, minor ?? 0, patch]);
      }
      if (typeof minor !== "undefined") {
        return below([major, minor + 1, 0]);
      }
      return below([major + 1, 0, 0]);
    case "<":
      if (typeof patch !== "undefined") {
        return below([major, minor ?? 0, patch]);
      }
      if (typeof minor !== "undefined") {
        return below([major, minor, 0]);
      }
      return below([major, 0, 0]);
    case "=":
    default:
      if (typeof patch !== "undefined") {
        return (version) =>
          compare(version, [major, minor ?? 0, patch]) === 0;
      }
      if (typeof minor !== "undefined") {
        const low = atLeast([major, minor, 0]);
        const high = below([major, minor + 1, 0]);
        return (version) => low(version) && high(version);
      }
      {
        const low = atLeast([major, 0, 0]);
        const high = below([major + 1, 0, 0]);
        return (version) => low(version) && high(version);
      }
  }
}

function rangeSet(set: string): Compare | undefined {
  const trimmed = set.trim();
  if (!trimmed.length || trimmed === "*" || trimmed === "latest") {
    return () => true;
  }
  const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(trimmed);
  if (hyphen) {
    const from = toNumericVersion(hyphen[1]);
    const to = toNumericVersion(hyphen[2]);
    if (!from || !to) return undefined;
    const low = atLeast(from);
    const high = atMost(to);
    return (version) => low(version) && high(version);
  }
  const comparators: Compare[] = [];
  for (const token of trimmed.split(/\s+/)) {
    const parsed = rangeToken(token);
    if (!parsed) return undefined;
    comparators.push(parsed);
  }
  return (version) => comparators.every((comparator) => comparator(version));
}

/**
 * @description Tests whether an installed version satisfies a declared semver range.
 * @summary Supports `||` unions, hyphen ranges (`a - b`), caret (`^`), tilde (`~`), and the
 * comparator operators `>=`, `>`, `<=`, `<`, and `=` with optional wildcards (`x`, `X`, `*`) and
 * partial versions. A range set that cannot be parsed makes the result indeterminate: the function
 * returns `true` if any parsable set matches, `false` when every set parsed and none matched, and
 * `undefined` when nothing matched but at least one set was unparsable (or the version itself is
 * unparsable). Callers treat `undefined` as "cannot determine" and skip the check.
 * @function rangeSatisfies
 * @param {string} range - Declared semver range (for example `^1.2.0` or `>=2 <3`).
 * @param {string} version - Installed version to test (for example `1.5.3`).
 * @returns {boolean | undefined} `true` when satisfied, `false` when provably not satisfied, or `undefined` when it cannot be determined.
 * @memberOf module:docaf
 */
export function rangeSatisfies(
  range: string,
  version: string
): boolean | undefined {
  const numeric = toNumericVersion(version);
  if (!numeric) return undefined;
  let unknown = false;
  for (const set of range.split("||")) {
    const comparator = rangeSet(set);
    if (!comparator) {
      unknown = true;
      continue;
    }
    if (comparator(numeric)) return true;
  }
  return unknown ? undefined : false;
}

const PEER_CHECKS: Array<{
  packageName: string;
  label: string;
  version: (host: HostPluginVersions) => string | undefined;
}> = [
  {
    packageName: "@angular/core",
    label: "Angular (@angular/core)",
    version: (host) => host.angular,
  },
  {
    packageName: "@decaf-ts/ui-decorators",
    label: "the Decaf plugin API (@decaf-ts/ui-decorators)",
    version: (host) => host.uiDecorators,
  },
];

/**
 * @description Compares a plugin's declared peer ranges against the installed host versions.
 * @summary Reads the plugin's `peerDependencies` with {@link readPluginPeerDependencies} and checks
 * the ranges for `@angular/core` and `@decaf-ts/ui-decorators` against the supplied host versions
 * using {@link rangeSatisfies}. A range that the check reports as `false` produces one
 * error-severity diagnostic (`DOCAF_PLUGIN_PEER_MISMATCH`) explaining the declared range, the
 * installed version, and how to resolve the incompatibility. Undeclared peers, unresolved versions,
 * and indeterminate ranges are skipped rather than flagged.
 * @function checkPluginPeers
 * @param {DocsPluginPackage} plugin - The resolved plugin package whose peer ranges are checked.
 * @param {HostPluginVersions} host - Installed host package versions to compare against.
 * @returns {DocsDiagnostic[]} Error diagnostics for incompatible peer ranges; empty when all declared peers are compatible.
 * @memberOf module:docaf
 */
export function checkPluginPeers(
  plugin: DocsPluginPackage,
  host: HostPluginVersions
): DocsDiagnostic[] {
  const peers = readPluginPeerDependencies(plugin.packageDir);
  const diagnostics: DocsDiagnostic[] = [];
  for (const check of PEER_CHECKS) {
    const declared = peers[check.packageName];
    const installed = check.version(host);
    if (!declared || !installed) continue;
    if (rangeSatisfies(declared, installed) === false) {
      diagnostics.push({
        severity: "error",
        code: "DOCAF_PLUGIN_PEER_MISMATCH",
        message: `Plugin "${plugin.manifest.id}" (${plugin.spec}) declares peerDependency "${check.packageName}": "${declared}", which is incompatible with the ${check.label} version ${installed} bundled with docaf. Widen the plugin's "${check.packageName}" peer range to include ${installed}, or install a docaf release built for "${declared}".`,
      });
    }
  }
  return diagnostics;
}
