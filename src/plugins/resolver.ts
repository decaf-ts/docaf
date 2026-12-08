import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { parsePluginManifest } from "@decaf-ts/integrations/plugins/sdk";
import { DocsBuildError } from "../generator/diagnostics";
import type { DocsPluginPackage } from "./types";

function pluginFailure(code: string, message: string): DocsBuildError {
  return new DocsBuildError([{ severity: "error", code, message }]);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

/**
 * @description Reports whether a plugin allowlist entry refers to a filesystem path.
 * @summary Treats `./`, `../`, absolute POSIX paths, `file:` URLs, `~` home paths, Windows drive
 * paths, and any non-scoped spec containing a separator as paths. Bare names and `@scope/name`
 * specs are left to npm resolution.
 * @param {string} spec - The allowlist entry to classify.
 * @returns {boolean} `true` when the entry is a filesystem path, `false` for an npm package spec.
 * @function isPluginPathSpec
 * @memberOf module:docaf
 */
export function isPluginPathSpec(spec: string): boolean {
  return (
    spec.startsWith("./") ||
    spec.startsWith("../") ||
    spec.startsWith("/") ||
    spec.startsWith("file:") ||
    spec.startsWith("~") ||
    (!spec.startsWith("@") && /[\\/]/.test(spec)) ||
    /^[A-Za-z]:[\\/]/.test(spec)
  );
}

/**
 * @description Splits an npm package spec into its name and optional version range.
 * @summary Handles both scoped (`@scope/name@range`) and unscoped (`name@range`) specs, splitting
 * on the version separator rather than the leading `@` of a scope. Returns just the name when no
 * range is present.
 * @param {string} spec - The npm package spec to split.
 * @returns {{ name: string, range?: string }} The package name and, when present, its range.
 * @function splitNpmPackageSpec
 * @memberOf module:docaf
 */
export function splitNpmPackageSpec(spec: string): {
  name: string;
  range?: string;
} {
  if (spec.startsWith("@")) {
    const slash = spec.indexOf("/");
    const at = spec.indexOf("@", slash + 1);
    if (at > slash) {
      return {
        name: spec.slice(0, at),
        range: spec.slice(at + 1) || undefined,
      };
    }
    return { name: spec };
  }
  const at = spec.indexOf("@");
  if (at > 0) {
    return { name: spec.slice(0, at), range: spec.slice(at + 1) || undefined };
  }
  return { name: spec };
}

function resolveNodePackageDir(root: string, name: string): string | undefined {
  const requireFrom = createRequire(path.join(root, "package.json"));
  let searchPaths: string[] = [];
  try {
    searchPaths = requireFrom.resolve.paths(name) ?? [];
  } catch {
    searchPaths = [];
  }
  if (!searchPaths.includes(path.join(root, "node_modules"))) {
    searchPaths.unshift(path.join(root, "node_modules"));
  }
  for (const directory of searchPaths) {
    const candidate = path.join(directory, name);
    if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
  }
  return undefined;
}

function vendoredPackageDir(
  extraRoots: readonly string[],
  spec: string
): string | undefined {
  const { name } = splitNpmPackageSpec(spec);
  if (!name) return undefined;
  const base = name.startsWith("@") ? name.slice(name.indexOf("/") + 1) : name;
  for (const extraRoot of extraRoots) {
    for (const candidate of [
      path.join(extraRoot, "packages", base),
      path.join(extraRoot, "packages", name),
    ]) {
      if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
    }
  }
  return undefined;
}

function resolvePackageDir(
  root: string,
  spec: string,
  extraRoots: readonly string[] = []
): string {
  const localCandidate = path.resolve(
    root,
    (spec.startsWith("file:") ? spec.slice("file:".length) : spec).replace(
      /^~(?=$|[\\/])/,
      process.env.HOME ?? "~"
    )
  );
  const looksLocal =
    isPluginPathSpec(spec) ||
    (fs.existsSync(localCandidate) &&
      fs.existsSync(path.join(localCandidate, "package.json")));
  if (!looksLocal) {
    const { name } = splitNpmPackageSpec(spec);
    if (!name) {
      throw pluginFailure(
        "DOCAF_PLUGIN_SPEC_INVALID",
        `Plugin allowlist entry "${spec}" is not a valid npm package name or path.`
      );
    }
    for (const searchRoot of [root, ...extraRoots]) {
      const directory = resolveNodePackageDir(searchRoot, name);
      if (directory) return directory;
    }
    const vendored = vendoredPackageDir(extraRoots, spec);
    if (vendored) return vendored;
    throw pluginFailure(
      "DOCAF_PLUGIN_PACKAGE_NOT_FOUND",
      `Plugin "${spec}" is not installed under the project's node_modules. Install it and name it explicitly with --plugin; installed-but-unlisted packages are never loaded automatically.`
    );
  }

  const directory = localCandidate;
  if (!fs.existsSync(directory)) {
    throw pluginFailure(
      "DOCAF_PLUGIN_PACKAGE_NOT_FOUND",
      `Plugin path "${spec}" does not exist (resolved to ${directory}).`
    );
  }
  if (!fs.existsSync(path.join(directory, "package.json"))) {
    throw pluginFailure(
      "DOCAF_PLUGIN_PACKAGE_NOT_FOUND",
      `Plugin path "${spec}" does not contain a package.json (resolved to ${directory}).`
    );
  }
  return directory;
}

function readPackageJson(packageDir: string, spec: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(
      fs.readFileSync(path.join(packageDir, "package.json"), "utf8")
    );
    if (!isPlainObject(parsed)) {
      throw new Error("package.json must contain a JSON object");
    }
    return parsed;
  } catch (error) {
    throw pluginFailure(
      "DOCAF_PLUGIN_MANIFEST_UNREADABLE",
      `Cannot read package.json for plugin "${spec}" at ${packageDir}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}

function exportEntry(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (!isPlainObject(value)) return undefined;
  for (const key of ["import", "default", "require", "module"]) {
    const entry = exportEntry(value[key]);
    if (entry) return entry;
  }
  return undefined;
}

function resolveEntrySpec(raw: Record<string, unknown>): string | undefined {
  const decaf = isPlainObject(raw.decaf) ? raw.decaf : undefined;
  const plugin = decaf && isPlainObject(decaf.plugin) ? decaf.plugin : undefined;
  const declared = plugin?.entry;
  if (typeof declared !== "undefined") {
    if (typeof declared !== "string" || !declared.trim().length) {
      throw pluginFailure(
        "DOCAF_PLUGIN_ENTRY_INVALID",
        'Plugin manifest "decaf.plugin.entry" must be a non-empty string when present.'
      );
    }
    return declared;
  }
  if (typeof raw.main === "string" && raw.main.trim().length) return raw.main;
  if (isPlainObject(raw.exports)) {
    return exportEntry(raw.exports["."]);
  }
  return exportEntry(raw.exports);
}

function isInside(directory: string, candidate: string): boolean {
  const relative = path.relative(directory, candidate);
  return !relative.startsWith("..") && !path.isAbsolute(relative);
}

function resolveEntryPath(
  packageDir: string,
  raw: Record<string, unknown>,
  spec: string
): { absolute: string; relative: string } {
  const declared = resolveEntrySpec(raw);
  if (!declared) {
    throw pluginFailure(
      "DOCAF_PLUGIN_ENTRY_MISSING",
      `Plugin "${spec}" declares no entry module. Set "decaf.plugin.entry", or provide "main" or an "exports" entry in package.json.`
    );
  }
  const normalized = declared.startsWith("file:")
    ? declared.slice("file:".length)
    : declared;
  const absolute = path.resolve(packageDir, normalized);
  if (!isInside(packageDir, absolute)) {
    throw pluginFailure(
      "DOCAF_PLUGIN_ENTRY_INVALID",
      `Plugin "${spec}" entry "${declared}" resolves outside the plugin package.`
    );
  }
  if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
    throw pluginFailure(
      "DOCAF_PLUGIN_ENTRY_MISSING",
      `Plugin "${spec}" entry "${declared}" does not exist at ${absolute}.`
    );
  }
  return {
    absolute,
    relative: path.relative(packageDir, absolute).split(path.sep).join("/"),
  };
}

/**
 * @description Computes the SHA-256 hex digest of a file's contents.
 * @summary Reads the file synchronously and hashes it, producing the same digest used for plugin
 * entry integrity and asset references in the catalog.
 * @param {string} filePath - Absolute path to the file to hash.
 * @returns {string} The lowercase SHA-256 hex digest of the file contents.
 * @function sha256File
 * @memberOf module:docaf
 */
export function sha256File(filePath: string): string {
  return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

/**
 * @description Resolves one plugin allowlist entry to a concrete package.
 * @summary Accepts an npm package name/range or a local path and returns the resolved package
 * directory, parsed manifest, entry module, and entry hash. Local paths resolve directly; package
 * names are searched under the project `node_modules` and then under `extraRoots`. When not found
 * there, `extraRoots` are also probed for a vendored copy under `<root>/packages/<name>` (the
 * default-plugin layout), so the built-in generator plugins resolve from a source checkout. Every
 * failure is reported as a {@link DocsBuildError} with a `DOCAF_PLUGIN_*` code.
 * @function resolveDocsPluginPackage
 * @param {string} root - The project root used to locate `node_modules`.
 * @param {string} spec - The allowlist entry: an npm package name/range or a filesystem path.
 * @param {ReadonlyArray<string>} [extraRoots] - Additional roots searched for `node_modules` and vendored `packages/<name>` copies (e.g. the docaf package root).
 * @returns {DocsPluginPackage} The resolved package metadata, manifest, and entry details.
 * @throws {DocsBuildError} When the spec is invalid, the package cannot be found, or its manifest or entry is invalid.
 * @memberOf module:docaf
 */
export function resolveDocsPluginPackage(
  root: string,
  spec: string,
  extraRoots: readonly string[] = []
): DocsPluginPackage {
  if (typeof spec !== "string" || !spec.trim().length) {
    throw pluginFailure(
      "DOCAF_PLUGIN_SPEC_INVALID",
      "Plugin allowlist entries must be non-empty npm package names or paths."
    );
  }
  const packageDir = resolvePackageDir(root, spec.trim(), extraRoots);
  const raw = readPackageJson(packageDir, spec);
  let manifest;
  try {
    manifest = parsePluginManifest(raw);
  } catch (error) {
    throw pluginFailure(
      "DOCAF_PLUGIN_MANIFEST_INVALID",
      `Plugin "${spec}" has an invalid package.json manifest: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  const entry = resolveEntryPath(packageDir, raw, spec);
  return {
    spec,
    packageDir,
    packageName:
      typeof raw.name === "string" && raw.name.trim().length
        ? raw.name
        : manifest.name,
    packageVersion:
      typeof raw.version === "string" && raw.version.trim().length
        ? raw.version
        : "0.0.0",
    manifest,
    entryPath: entry.absolute,
    entryRelativePath: entry.relative,
    entrySha256: sha256File(entry.absolute),
  };
}

/**
 * @description Resolves every allowlist entry to a plugin package.
 * @summary Maps {@link resolveDocsPluginPackage} over the allowlist, preserving order and using no
 * extra roots. The first unresolvable entry throws its {@link DocsBuildError}.
 * @function resolveDocsPluginPackages
 * @param {string} root - The project root used to locate `node_modules`.
 * @param {ReadonlyArray<string>} allowlist - The plugin specs to resolve.
 * @returns {DocsPluginPackage[]} The resolved packages in allowlist order.
 * @throws {DocsBuildError} When any entry cannot be resolved.
 * @memberOf module:docaf
 */
export function resolveDocsPluginPackages(
  root: string,
  allowlist: readonly string[]
): DocsPluginPackage[] {
  return allowlist.map((spec) => resolveDocsPluginPackage(root, spec));
}
