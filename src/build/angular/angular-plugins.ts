import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type {
  DocsPluginHostResult,
  DocsPluginPackage,
} from "../../plugins/types";
import { isPluginPathSpec } from "../../plugins/resolver";
import type { AngularBuildHost } from "./angular-build-host";
import { explicitRelative, isRenderablePlugin } from "./angular-build-utils";

/**
 * @description Stages the allowlisted plugins into the generated Angular application.
 * @summary Works from the captured {@link AngularBuildHostState.pluginHost}; when it is absent
 * the method is a no-op that returns no translations. For every plugin (sorted by manifest id
 * for determinism) it copies the catalog's static, non-remote assets from the plugin package
 * into the app's `public` tree using each asset's `target` path, records the catalog's theme
 * stylesheets in {@link AngularBuildHostState.pluginThemeLinks} (resolving relative asset
 * references to their copied `target`), and deep-merges the locale files of each contribution
 * into the namespace-keyed `translations` result. The full catalog is written to
 * `assets/plugins/plugins.json`, the theme links are appended to the customization CSS, and
 * {@link renderPluginRegistry} produces the registry source stored in
 * {@link AngularBuildHostState.pluginRegistrySource}.
 * @param {AngularBuildHost} host - Shared host carrying the plugin host state and customization.
 * @param {string} appDir - Root of the scaffolded Angular app.
 * @param {string} appSourceDir - The app's `src/app` directory, used to compute relative
 * plugin import specifiers.
 * @returns {Promise<Record<string, unknown>>} Locale namespaces keyed by namespace, ready to
 * merge into the generated `en.js` translation payload.
 * @function preparePluginResources
 * @category Build
 * @memberOf module:docaf.build
 */
export async function preparePluginResources(
  host: AngularBuildHost,
  appDir: string,
  appSourceDir: string
): Promise<Record<string, unknown>> {
  host.pluginThemeLinks = [];
  host.pluginRegistrySource = "";
  const pluginHost = host.pluginHost;
  const plugins = [...(pluginHost?.plugins ?? [])].sort((left, right) =>
    left.manifest.id.localeCompare(right.manifest.id)
  );
  const catalog = pluginHost?.catalog;
  const byId = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin]));
  const assetsRoot = path.join(appDir, "public", "assets", "plugins");
  await fs.rm(assetsRoot, { recursive: true, force: true });
  const translations: Record<string, unknown> = {};

  if (catalog) {
    for (const plugin of plugins) {
      const entry = catalog.plugins.find(
        (candidate) => candidate.id === plugin.manifest.id
      );
      for (const asset of entry?.assets ?? []) {
        if (asset.remote || !asset.path || !asset.target) continue;
        const source = path.join(plugin.packageDir, asset.path);
        if (!existsSync(source)) continue;
        const destination = path.join(appDir, "public", asset.target);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await fs.copyFile(source, destination);
      }
    }

    const themeLinks: string[] = [];
    for (const contribution of catalog.contributions.theme) {
      const entry = catalog.plugins.find(
        (candidate) => candidate.id === contribution.pluginId
      );
      for (const stylesheet of contribution.stylesheets) {
        if (/^https:\/\//i.test(stylesheet)) {
          if (!themeLinks.includes(stylesheet)) themeLinks.push(stylesheet);
          continue;
        }
        const asset = entry?.assets.find(
          (candidate) =>
            candidate.kind === "theme" && candidate.reference === stylesheet
        );
        const href = asset?.target ?? stylesheet;
        if (!themeLinks.includes(href)) themeLinks.push(href);
      }
    }
    host.pluginThemeLinks = themeLinks;

    for (const locale of catalog.contributions.locales) {
      const plugin = byId.get(locale.pluginId ?? "");
      const entry = catalog.plugins.find(
        (candidate) => candidate.id === locale.pluginId
      );
      if (!plugin) continue;
      for (const file of locale.files) {
        const asset = entry?.assets.find(
          (candidate) =>
            candidate.kind === "locale" && candidate.reference === file
        );
        if (!asset?.path) continue;
        try {
          const parsed = JSON.parse(
            await fs.readFile(path.join(plugin.packageDir, asset.path), "utf8")
          ) as unknown;
          if (parsed === null || typeof parsed !== "object") continue;
          const existing =
            translations[locale.namespace] &&
            typeof translations[locale.namespace] === "object"
              ? (translations[locale.namespace] as Record<string, unknown>)
              : {};
          translations[locale.namespace] = {
            ...existing,
            ...(parsed as Record<string, unknown>),
          };
        } catch {
          // Unreadable locale assets are reported by asset validation.
        }
      }
    }

    await host.writeJson(path.join(assetsRoot, "plugins.json"), catalog);
  }

  if (host.customization) {
    for (const link of host.pluginThemeLinks) {
      if (!host.customization.css.includes(link)) {
        host.customization.css.push(link);
      }
    }
  }

  host.pluginRegistrySource = renderPluginRegistry(
    plugins,
    catalog,
    appSourceDir
  );
  return translations;
}

/**
 * @description Generates the source of the scaffold's `plugin-registry.ts` module.
 * @summary Emits a TypeScript module that imports each allowlisted plugin package as a
 * namespace, then re-exports a single `DOCS_ANGULAR_PLUGINS` object. That object exposes the
 * catalog's `panels`, `pages`, `theme`, and `locales` contributions and a `components` map built
 * from every function exported by a plugin (keyed by both `<pluginId>:<name>` and plain
 * `<name>`), so the generated routes and runtime registry can resolve plugin pages and panels
 * statically. With no plugins the module exports an empty registry constant. The emitted code
 * is marked `@ts-nocheck` because it imports arbitrary plugin entrypoints.
 * @param {readonly DocsPluginPackage[]} plugins - Allowlisted plugin packages, already sorted
 * by manifest id.
 * @param {DocsPluginHostResult["catalog"] | undefined} catalog - The deterministic contribution
 * catalog; when absent an empty catalog is emitted.
 * @param {string} appSourceDir - The app's `src/app` directory, used to compute plugin import
 * specifiers.
 * @returns {string} The generated module source, written later by
 * {@link writeProjectFiles}.
 * @function renderPluginRegistry
 * @category Build
 * @memberOf module:docaf.build
 */
export function renderPluginRegistry(
  plugins: readonly DocsPluginPackage[],
  catalog: DocsPluginHostResult["catalog"] | undefined,
  appSourceDir: string
): string {
  const header = [
    "// @ts-nocheck",
    "// Generated by @decaf-ts/docaf. Do not edit by hand.",
  ];
  const renderablePlugins = plugins.filter((plugin) =>
    isRenderablePlugin(plugin, catalog)
  );
  if (!renderablePlugins.length) {
    return [
      ...header,
      "const CATALOG = { panels: [], pages: [], theme: [], locales: [], flow: [], generators: [], catalogRevision: 1 };",
      "export const DOCS_ANGULAR_PLUGINS = { panels: [], pages: [], theme: [], locales: [], components: {} };",
      "",
    ].join("\n");
  }
  const imports = renderablePlugins.map(
    (plugin, index) =>
      `import * as docsPlugin${index} from ${JSON.stringify(
        pluginImportSpec(plugin, appSourceDir)
      )};`
  );
  const spreads = renderablePlugins.map(
    (plugin, index) =>
      `    ...docsComponentsFor(docsPlugin${index}, ${JSON.stringify(
        plugin.manifest.id
      )}),`
  );
  const catalogJson = JSON.stringify(
    catalog?.contributions ?? {
      catalogRevision: 1,
      panels: [],
      pages: [],
      flow: [],
      theme: [],
      locales: [],
      generators: [],
    }
  );
  return [
    ...header,
    ...imports,
    "",
    "function docsComponentsFor(namespace, pluginId) {",
    "  const components = {};",
    "  for (const [name, value] of Object.entries(namespace)) {",
    '    if (typeof value !== "function") continue;',
    "    components[`${pluginId}:${name}`] = value;",
    "    if (!(name in components)) components[name] = value;",
    "  }",
    "  return components;",
    "}",
    "",
    `const CATALOG = ${catalogJson};`,
    "",
    "export const DOCS_ANGULAR_PLUGINS = {",
    "  panels: CATALOG.panels,",
    "  pages: CATALOG.pages,",
    "  theme: CATALOG.theme,",
    "  locales: CATALOG.locales,",
    "  components: {",
    ...spreads,
    "  },",
    "};",
    "",
  ].join("\n");
}

/**
 * @description Computes the module specifier used to import a plugin from the generated registry.
 * @summary Path-like specs (local directories, `file:` URLs, or absolute paths, as classified
 * by {@link isPluginPathSpec}) resolve to an explicit relative specifier pointing at the
 * plugin's resolved entry file inside the scaffold; package specs are emitted verbatim as the
 * package name so Angular's AOT build resolves them from `node_modules`.
 * @param {DocsPluginPackage} plugin - Resolved plugin package to import.
 * @param {string} appSourceDir - The app's `src/app` directory the relative specifier is
 * resolved from.
 * @returns {string} The import specifier for the generated `plugin-registry.ts`.
 * @function pluginImportSpec
 * @category Build
 * @memberOf module:docaf.build
 */
export function pluginImportSpec(
  plugin: DocsPluginPackage,
  appSourceDir: string
): string {
  if (isPluginPathSpec(plugin.spec)) {
    return explicitRelative(appSourceDir, plugin.entryPath);
  }
  return plugin.packageName;
}
