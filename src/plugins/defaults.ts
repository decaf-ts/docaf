import path from "node:path";
import fs from "node:fs";

/**
 * @description Package names enabled by docaf's default plugin allowlist.
 * @summary The built-in `@component` and `@story` generator plugins. They are ordinary
 * `decaf.plugin` packages loaded through the same explicit allowlist as any other plugin, so a
 * project can disable one individually with a `!<spec>` entry in its allowlist.
 * @const DEFAULT_PLUGIN_PACKAGES
 * @type {ReadonlyArray<string>}
 * @memberOf module:docaf
 */
export const DEFAULT_PLUGIN_PACKAGES: readonly string[] = [
  "@decaf-ts/docaf-plugin-component",
  "@decaf-ts/docaf-plugin-storybook",
];

/**
 * @description Resolves the effective plugin allowlist from defaults, project, and CLI entries.
 * @summary Concatenates {@link DEFAULT_PLUGIN_PACKAGES}, the project entries, and the CLI entries,
 * trimming blanks and de-duplicating in first-seen order. An entry prefixed with `!` removes the
 * named spec from the result regardless of where it was added, which is how a default plugin is
 * disabled individually; the removal is applied after all entries are collected.
 * @function mergePluginAllowlist
 * @param {ReadonlyArray<string>} projectEntries - Allowlist entries from the project configuration.
 * @param {ReadonlyArray<string>} [cliEntries] - Allowlist entries appended from the CLI command line.
 * @returns {string[]} The ordered, de-duplicated allowlist with all removed specs stripped out.
 * @memberOf module:docaf
 */
export function mergePluginAllowlist(
  projectEntries: readonly string[],
  cliEntries: readonly string[] = []
): string[] {
  const seen: string[] = [];
  const removed = new Set<string>();
  for (const raw of [...DEFAULT_PLUGIN_PACKAGES, ...projectEntries, ...cliEntries]) {
    if (typeof raw !== "string") continue;
    const trimmed = raw.trim();
    if (!trimmed.length) continue;
    if (trimmed.startsWith("!")) {
      const target = trimmed.slice(1).trim();
      if (target) removed.add(target);
      continue;
    }
    if (!seen.includes(trimmed)) seen.push(trimmed);
  }
  return seen.filter((entry) => !removed.has(entry));
}

/**
 * @description Returns the vendored package directory for a default plugin, when present.
 * @summary When docaf runs from a source checkout that vendors the plugin packages under
 * `<packageRoot>/packages`, returns that directory for one of {@link DEFAULT_PLUGIN_PACKAGES}.
 * Returns `undefined` when the spec is not a default plugin or no such directory with a
 * `package.json` exists, so the caller resolves the spec from `node_modules` instead.
 * @function localDefaultPluginDir
 * @param {string} packageRoot - The docaf package root that may contain a `packages` directory.
 * @param {string} spec - The plugin package spec to locate.
 * @returns {string | undefined} The vendored package directory, or `undefined` when none exists.
 * @memberOf module:docaf
 */
export function localDefaultPluginDir(
  packageRoot: string,
  spec: string
): string | undefined {
  if (!DEFAULT_PLUGIN_PACKAGES.includes(spec)) return undefined;
  const base = spec.slice(spec.indexOf("/") + 1);
  const candidate = path.join(packageRoot, "packages", base);
  return fs.existsSync(path.join(candidate, "package.json"))
    ? candidate
    : undefined;
}
