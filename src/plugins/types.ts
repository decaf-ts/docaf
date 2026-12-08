import type {
  ContributionCatalog,
  ParsedPluginManifest,
  PluginContribution,
} from "@decaf-ts/integrations/plugins/sdk";
import type { DocsGeneratorRegistration } from "../generator/generator";

/**
 * @description Free-form per-build plugin settings supplied by the CLI.
 * @summary An untyped key/value bag passed into each plugin's {@link DocsPluginContext} and folded
 * into the catalog's `settingsDigest`, so changing plugin options yields a new catalog revision.
 * Values should be JSON-serialisable so the digest stays stable across builds.
 * @typedef {Record<string, unknown>} DocsPluginSettings
 * @memberOf module:docaf
 */
export type DocsPluginSettings = Record<string, unknown>;

/**
 * @description One resolved plugin package participating in a build.
 * @summary Carries everything the host, catalog, and Angular target need about an allowlisted
 * plugin: the original allowlist spec, its resolved package directory and manifest name/version,
 * the parsed manifest, and the absolute and package-relative entry paths plus the entry content
 * hash used for cache-busting and integrity.
 * @interface DocsPluginPackage
 * @memberOf module:docaf
 */
export interface DocsPluginPackage {
  /** Allowlist entry that resolved to this package (npm name/range or filesystem path). */
  spec: string;
  /** Absolute path to the plugin package directory. */
  packageDir: string;
  /** Package name declared by the plugin manifest. */
  packageName: string;
  /** Package version declared by the plugin manifest. */
  packageVersion: string;
  /** Parsed `decaf.plugin` manifest holding the plugin id, capabilities, and entry. */
  manifest: ParsedPluginManifest;
  /** Absolute path to the plugin's entry module. */
  entryPath: string;
  /** Entry path relative to {@link DocsPluginPackage.packageDir}, using POSIX separators. */
  entryRelativePath: string;
  /** SHA-256 hash of the entry module contents. */
  entrySha256: string;
}

/**
 * @description Reference to one static asset contributed by a plugin.
 * @summary Describes a theme stylesheet or locale file declared by a plugin contribution. Remote
 * `https` assets stay as URL references, while local assets are resolved inside the package and
 * given a copied `target` path plus a content hash; insecure `http` references are rejected while
 * the catalog is built.
 * @interface DocsPluginAssetRef
 * @memberOf module:docaf
 */
export interface DocsPluginAssetRef {
  /** Id of the plugin that contributed the asset. */
  pluginId: string;
  /** Asset category: a `theme` stylesheet or a `locale` file. */
  kind: "theme" | "locale";
  /** Reference as declared by the contribution (URL or package-relative path). */
  reference: string;
  /** True when the asset is served from a remote `https` URL and is not copied locally. */
  remote: boolean;
  /** Package-relative path of a local asset, when not remote. */
  path?: string;
  /** Output path a local asset is copied to under the generated site, when not remote. */
  target?: string;
  /** SHA-256 hash of a local asset's contents, when not remote. */
  sha256?: string;
}

/**
 * @description Catalog entry for a single plugin, as written to `plugins.json`.
 * @summary Pairs the plugin's identity and metadata with its sorted contributions and asset
 * references so the generated Angular app and any tooling can resolve pages, panels, themes, and
 * locales without re-reading the plugin package.
 * @interface DocsPluginCatalogEntry
 * @memberOf module:docaf
 */
export interface DocsPluginCatalogEntry {
  /** Plugin id declared by the manifest. */
  id: string;
  /** Package name declared by the manifest. */
  packageName: string;
  /** Package version declared by the manifest. */
  version: string;
  /** Plugin API version the manifest targets. */
  apiVersion: number;
  /** Capabilities declared by the manifest, sorted for determinism. */
  capabilities: string[];
  /** Entry module path and content hash. */
  entry: {
    path: string;
    sha256: string;
  };
  /** Contributions owned by this plugin, sorted by {@link compareContributions}. */
  contributions: PluginContribution[];
  /** Static assets contributed by this plugin. */
  assets: DocsPluginAssetRef[];
}

/**
 * @description Complete, deterministic plugin catalog for a build.
 * @summary Bundles every allowlisted plugin's entry, the flattened contribution catalog, an
 * optional digest of the build settings, and a top-level `digest` over the whole structure. It is
 * serialised canonically so identical inputs produce byte-identical output.
 * @interface DocsPluginsCatalog
 * @memberOf module:docaf
 */
export interface DocsPluginsCatalog {
  /** Catalog schema version. */
  schemaVersion: 1;
  /** One entry per allowlisted plugin, sorted by id. */
  plugins: DocsPluginCatalogEntry[];
  /** All contributions flattened into the shared contribution catalog shape. */
  contributions: ContributionCatalog;
  /** Digest of the plugin settings, when any were supplied. */
  settingsDigest?: string;
  /** SHA-256 digest over the catalog contents. */
  digest: string;
}

/**
 * @description Outcome of a successful {@link buildDocsPluginHost} run.
 * @summary Bundles the assembled plugin catalog, the resolved plugin packages, the catalog path,
 * and the generator registrations contributed by the loaded plugins.
 * @interface DocsPluginHostResult
 * @memberOf module:docaf
 */
export interface DocsPluginHostResult {
  /** The assembled plugin catalog, including contributions, assets, and digests. */
  catalog: DocsPluginsCatalog;
  /** The resolved plugin packages included in the build. */
  plugins: DocsPluginPackage[];
  /** Filesystem path the catalog is written to. */
  catalogPath: string;
  /** Generator registrations collected from every loaded plugin, in load order. */
  generators: DocsGeneratorRegistration[];
}

/**
 * @description A loaded plugin module namespace.
 * @summary The runtime object produced by importing a plugin entry; the host scans it (and its
 * `default` export) for `PluginDefinition` and `PluginBundle` values to set up.
 * @typedef {Record<string, unknown>} DocsPluginModule
 * @memberOf module:docaf
 */
export type DocsPluginModule = Record<string, unknown>;

/**
 * @description Loads a plugin entry module from its filesystem path.
 * @summary Abstracts module import so the host can be tested with an in-memory loader. The default
 * implementation imports the entry through a file URL after the peer check passes.
 * @typedef {function(string): Promise<DocsPluginModule>} DocsPluginModuleLoader
 * @memberOf module:docaf
 */
export type DocsPluginModuleLoader = (
  entryPath: string
) => Promise<DocsPluginModule>;

/**
 * @description Options for {@link buildDocsPluginHost}.
 * @summary Supplies the project root used to resolve packages, the plugin allowlist, optional
 * settings, and the directories/paths the host writes to. A custom `loader` can replace module
 * import, and `docafPackageRoot` overrides the built-in package root used for peer checks.
 * @interface DocsPluginHostOptions
 * @memberOf module:docaf
 */
export interface DocsPluginHostOptions {
  /** Project root used to resolve plugin packages. */
  root: string;
  /** Allowlist of plugin specs (npm names/ranges or local paths) to load. */
  allowlist: readonly string[];
  /** Optional per-build plugin settings passed to each plugin context. */
  settings?: DocsPluginSettings;
  /** Directory the docs snapshot is written to. */
  snapshotDirectory: string;
  /** Path the plugin catalog is written to. */
  catalogPath: string;
  /** Optional module loader override, primarily for tests. */
  loader?: DocsPluginModuleLoader;
  /** Overrides the docaf package root used when checking plugin peer dependencies. */
  docafPackageRoot?: string;
}
