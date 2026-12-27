import { createHash } from "node:crypto";
import path from "node:path";
import type {
  DocsPluginPackage,
  DocsPluginsCatalog,
} from "../../plugins/types";

/**
 * @description Name of the throwaway Angular application directory created inside the output.
 * @summary The scaffold lives at `<output>/.docaf-angular-app` and is preserved during output
 * cleanup.
 * @const APP_DIRECTORY
 * @category Build
 * @memberOf module:docaf.build
 */
export const APP_DIRECTORY = ".docaf-angular-app";

/**
 * @description Packages that must be resolvable before the Angular target can build.
 * @summary Consumed by the validation stage, which checks each package from the project root
 * first and falls back to the docaf installation.
 * @const REQUIRED_PACKAGES
 * @category Build
 * @memberOf module:docaf.build
 */
export const REQUIRED_PACKAGES = [
  "@angular/core",
  "@angular/common",
  "@angular/router",
  "@angular/compiler",
  "@angular/compiler-cli",
  "@angular/build",
  "@angular/cli",
  "@ionic/angular",
  "@decaf-ts/for-angular",
];

/**
 * @description Escapes the five HTML-sensitive characters in a text value.
 * @summary Replaces `&`, `<`, `>`, `"`, and `'` with their HTML entities so the value can be
 * safely interpolated into generated HTML attributes and text nodes.
 * @param {string} value - Raw text to escape.
 * @returns {string} The HTML-escaped text.
 * @function escapeHtml
 * @category Build
 * @memberOf module:docaf.build
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * @description Converts an arbitrary label into a PascalCase identifier fragment.
 * @summary Replaces non-alphanumeric runs with spaces, capitalizes each remaining word, and
 * joins them; an empty input yields `"Docs"`. Used to derive deterministic component and file
 * names from documented component names.
 * @param {string} value - The label to normalize.
 * @returns {string} The PascalCase identifier fragment.
 * @function safeName
 * @category Build
 * @memberOf module:docaf.build
 */
export function safeName(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9]+/g, " ").trim();
  const parts = cleaned.length ? cleaned.split(/\s+/) : ["Docs"];
  return parts
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

/**
 * @description Builds a valid PascalCase TypeScript class name from a label.
 * @summary Applies {@link safeName} and prefixes `"Docs"` when the result would otherwise start
 * with a digit, ensuring the name is a legal identifier.
 * @param {string} value - The label to convert.
 * @returns {string} A valid PascalCase class name.
 * @function pascal
 * @category Build
 * @memberOf module:docaf.build
 */
export function pascal(value: string): string {
  const safe = safeName(value);
  return /^[0-9]/.test(safe) ? `Docs${safe}` : safe;
}

/**
 * @description Decides whether a plugin contributes renderable UI content to the Angular site.
 * @summary Returns true when the plugin's catalog entry is missing, has no contributions, or
 * has at least one contribution that is not a `generator` contribution. Plugins that only
 * contribute generators are excluded from the generated Angular registry and tsconfig include
 * list.
 * @param {DocsPluginPackage} plugin - The resolved plugin package to inspect.
 * @param {DocsPluginsCatalog | undefined} catalog - The deterministic plugin catalog, when
 * available.
 * @returns {boolean} True when the plugin should be rendered into the Angular application.
 * @function isRenderablePlugin
 * @category Build
 * @memberOf module:docaf.build
 */
export function isRenderablePlugin(
  plugin: DocsPluginPackage,
  catalog: DocsPluginsCatalog | undefined
): boolean {
  const entry = catalog?.plugins.find(
    (candidate) => candidate.id === plugin.manifest.id
  );
  if (!entry || !entry.contributions.length) return true;
  return entry.contributions.some(
    (contribution) => contribution.kind !== "generator"
  );
}

/**
 * @description Pattern a property or event name must match to be emitted in a synthetic preview.
 * @summary Guards generated Angular template and class code against invalid identifiers when
 * building synthetic preview components.
 * @const CODE_IDENTIFIER_PATTERN
 * @category Build
 * @memberOf module:docaf.build
 */
export const CODE_IDENTIFIER_PATTERN = /^[_$A-Za-z][_$A-Za-z0-9]*$/;

/**
 * @description Computes a forward-slash relative module specifier between two paths.
 * @summary Resolves `target` relative to `from`, normalizes path separators to `/`, prefixes
 * `./` when needed, and strips a trailing `.ts`/`.tsx` extension so the result works as a
 * TypeScript import specifier.
 * @param {string} from - Source directory the specifier is resolved from.
 * @param {string} target - Target file path.
 * @returns {string} The explicit relative import specifier.
 * @function explicitRelative
 * @category Build
 * @memberOf module:docaf.build
 */
export function explicitRelative(from: string, target: string): string {
  let relative = path.relative(from, target).split(path.sep).join("/");
  if (!relative.startsWith(".")) relative = `./${relative}`;
  return relative.replace(/\.tsx?$/, "");
}

/**
 * @description Creates a deterministic pseudo-random number generator from a seed.
 * @summary Hashes the seed with SHA-256 and uses the first 32 bits as the initial state of a
 * 32-bit linear congruential generator, so the same seed always produces the same sequence. The
 * Angular target uses it to pick a footer slogan deterministically from the project name and
 * version, keeping repeated builds byte-for-byte stable.
 * @param {string} seed - Value that seeds the generator (for example `"<name>:<version>"`).
 * @returns {() => number} A function returning successive numbers in the `[0, 1)` range.
 * @function deterministicRandom
 * @memberOf module:docaf.build
 */
export function deterministicRandom(seed: string): () => number {
  const digest = createHash("sha256").update(seed).digest();
  let value = digest.readUInt32BE(0);
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

/**
 * @description Checks whether a candidate path resolves inside a root directory.
 * @summary Resolves both paths and compares them with `path.relative`, returning true when the
 * candidate equals the root or is a descendant (the relative path neither starts with `..` nor
 * is absolute). Used as a containment guard before reading or copying project files.
 * @param {string} root - The directory that must contain the candidate.
 * @param {string} candidate - The path to test.
 * @returns {boolean} True when `candidate` is the root or inside it.
 * @function isInside
 * @category Build
 * @memberOf module:docaf.build
 */
export function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return (
    relative.length === 0 ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}
