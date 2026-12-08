import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  catalogFromContributions,
  type PluginContribution,
} from "@decaf-ts/integrations/plugins/sdk";
import { DocsBuildError } from "../generator/diagnostics";
import { canonicalize, stableStringify } from "../snapshot/canonical";
import type { DocsPluginRegistry } from "./registry";
import { sortContributions } from "./registry";
import { sha256File } from "./resolver";
import type {
  DocsPluginAssetRef,
  DocsPluginCatalogEntry,
  DocsPluginPackage,
  DocsPluginSettings,
  DocsPluginsCatalog,
} from "./types";

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function assetFailure(code: string, message: string): DocsBuildError {
  return new DocsBuildError([{ severity: "error", code, message }]);
}

function isInside(directory: string, candidate: string): boolean {
  const relative = path.relative(directory, candidate);
  return !relative.startsWith("..") && !path.isAbsolute(relative);
}

function localAsset(
  plugin: DocsPluginPackage,
  kind: "theme" | "locale",
  reference: string
): DocsPluginAssetRef {
  if (/^https:\/\//i.test(reference)) {
    return { pluginId: plugin.manifest.id, kind, reference, remote: true };
  }
  if (/^http:\/\//i.test(reference)) {
    throw assetFailure(
      "DOCAF_PLUGIN_ASSET_INVALID",
      `Plugin "${plugin.manifest.id}" declares insecure ${kind} asset "${reference}"; use https or a package-relative path.`
    );
  }
  const normalized = reference.startsWith("file:")
    ? reference.slice("file:".length)
    : reference;
  const absolute = path.resolve(plugin.packageDir, normalized);
  if (!isInside(plugin.packageDir, absolute)) {
    throw assetFailure(
      "DOCAF_PLUGIN_ASSET_INVALID",
      `Plugin "${plugin.manifest.id}" ${kind} asset "${reference}" resolves outside the plugin package.`
    );
  }
  if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) {
    throw assetFailure(
      "DOCAF_PLUGIN_ASSET_MISSING",
      `Plugin "${plugin.manifest.id}" ${kind} asset "${reference}" does not exist at ${absolute}.`
    );
  }
  const relative = path.relative(plugin.packageDir, absolute).split(path.sep).join("/");
  return {
    pluginId: plugin.manifest.id,
    kind,
    reference,
    remote: false,
    path: relative,
    target: `assets/plugins/${plugin.manifest.id}/${relative}`,
    sha256: sha256File(absolute),
  };
}

function buildAssetRefs(
  plugin: DocsPluginPackage,
  contributions: readonly PluginContribution[]
): DocsPluginAssetRef[] {
  const assets: DocsPluginAssetRef[] = [];
  for (const contribution of contributions) {
    if (contribution.kind === "theme") {
      for (const stylesheet of contribution.stylesheets) {
        assets.push(localAsset(plugin, "theme", stylesheet));
      }
    }
    if (contribution.kind === "locale") {
      for (const file of contribution.files) {
        assets.push(localAsset(plugin, "locale", file));
      }
    }
  }
  return assets.sort((left, right) =>
    `${left.kind}:${left.reference}`.localeCompare(
      `${right.kind}:${right.reference}`
    )
  );
}

/**
 * @description Hashes the build's plugin settings into a stable digest.
 * @summary Serialises the settings canonically and returns their SHA-256 hex digest, or
 * `undefined` when no settings were supplied so the catalog omits the field entirely. The digest is
 * folded into the catalog so a settings change is visible to consumers comparing revisions.
 * @param {DocsPluginSettings} [settings] - The per-build plugin settings, when present.
 * @returns {string | undefined} The settings digest, or `undefined` for no settings.
 * @function settingsDigest
 * @memberOf module:docaf
 */
export function settingsDigest(
  settings: DocsPluginSettings | undefined
): string | undefined {
  if (typeof settings === "undefined") return undefined;
  return sha256(stableStringify(settings));
}

/**
 * @description Assembles the deterministic plugin catalog for a build.
 * @summary Sorts the resolved plugins by manifest id, attaches each plugin's owned contributions
 * and static asset references, flattens every contribution into a shared catalog, includes the
 * optional {@link settingsDigest}, and computes a `digest` over the canonicalised result. Identical
 * inputs therefore always produce byte-identical catalogs.
 * @param {readonly DocsPluginPackage[]} plugins - The resolved allowlisted plugin packages.
 * @param {DocsPluginRegistry} registry - The registry holding every plugin's contributions.
 * @param {DocsPluginSettings} [settings] - Optional per-build plugin settings.
 * @returns {DocsPluginsCatalog} The assembled, digest-stamped catalog.
 * @function buildPluginsCatalog
 * @memberOf module:docaf
 */
export function buildPluginsCatalog(
  plugins: readonly DocsPluginPackage[],
  registry: DocsPluginRegistry,
  settings?: DocsPluginSettings
): DocsPluginsCatalog {
  const contributions = registry.list();
  const entries: DocsPluginCatalogEntry[] = [...plugins]
    .sort((left, right) => left.manifest.id.localeCompare(right.manifest.id))
    .map((plugin) => {
      const owned = sortContributions(
        contributions.filter(
          (contribution) => contribution.pluginId === plugin.manifest.id
        )
      );
      return {
        id: plugin.manifest.id,
        packageName: plugin.packageName,
        version: plugin.packageVersion,
        apiVersion: plugin.manifest.apiVersion,
        capabilities: [...plugin.manifest.capabilities].sort(),
        entry: {
          path: plugin.entryRelativePath,
          sha256: plugin.entrySha256,
        },
        contributions: owned,
        assets: buildAssetRefs(plugin, owned),
      };
    });

  const digest = settingsDigest(settings);
  const base = {
    schemaVersion: 1 as const,
    plugins: entries,
    contributions: catalogFromContributions(
      sortContributions(contributions),
      1
    ),
    ...(digest ? { settingsDigest: digest } : {}),
  };
  return {
    ...base,
    digest: sha256(stableStringify(base)),
  };
}

/**
 * @description Serialises a plugin catalog to canonical, pretty-printed JSON.
 * @summary Canonicalises the catalog (stable key and array ordering) and renders it with two-space
 * indentation plus a trailing newline, so the written file is byte-stable across builds.
 * @param {DocsPluginsCatalog} catalog - The catalog to serialise.
 * @returns {string} The canonical JSON text, newline-terminated.
 * @function serializePluginsCatalog
 * @memberOf module:docaf
 */
export function serializePluginsCatalog(catalog: DocsPluginsCatalog): string {
  return `${JSON.stringify(canonicalize(catalog), null, 2)}\n`;
}

/**
 * @description Writes a plugin catalog to disk atomically.
 * @summary Serialises the catalog with {@link serializePluginsCatalog} into a temporary sibling
 * file and renames it into place, removing the temporary file if the rename fails. Parent
 * directories are created as needed so callers can target a not-yet-existing output path.
 * @param {string} filePath - Destination path for the catalog JSON.
 * @param {DocsPluginsCatalog} catalog - The catalog to write.
 * @returns {Promise<void>} Resolves once the catalog is durably in place.
 * @function writePluginsCatalog
 * @memberOf module:docaf
 */
export async function writePluginsCatalog(
  filePath: string,
  catalog: DocsPluginsCatalog
): Promise<void> {
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  await fsp.writeFile(temporary, serializePluginsCatalog(catalog), "utf8");
  try {
    await fsp.rename(temporary, filePath);
  } catch (error) {
    await fsp.rm(temporary, { force: true });
    throw error;
  }
}
