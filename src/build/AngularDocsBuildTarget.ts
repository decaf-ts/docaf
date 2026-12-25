import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type {
  DocComponentEventRecord,
  DocComponentPropertyRecord,
  DocsSnapshotV1,
} from "../snapshot/records";
import { DocsBuildError } from "../generator/diagnostics";
import { resolveDocafPackageRoot } from "../package-root";
import { isPluginPathSpec } from "../plugins/resolver";
import type {
  DocsPluginHostResult,
  DocsPluginPackage,
  DocsPluginsCatalog,
} from "../plugins/types";
import { chooseSlogan } from "./slogans";
import {
  DocsSnapshotValidationError,
  validateDocsSnapshot,
} from "../snapshot/validate";
import {
  DocsBuildContext,
  DocsBuildResult,
  DocsBuildTarget,
} from "./DocsBuildTarget";
import {
  buildPageIndex,
  buildSearchIndex,
  renderStaticSite,
  writeStaticPages,
  prefixForRoute,
  type StaticPageAssets,
} from "./StaticSiteRenderer";
import { DocsDatabase } from "../database/DocsDatabase";
import { DocsPageService } from "../ui/DocsPageService";
import { hydrateDocsDatabase } from "../snapshot/hydrate";
import {
  canonicalDocsRoute,
  docsLayoutPayloadFile,
  docsNavigationPayloadFile,
  layoutPayloadScript,
  navigationPayloadScript,
  serializeDocsLayout,
  serializeDocsNavigation,
  type DocsNavigationPayload,
} from "../runtime/layout-payload";

const APP_DIRECTORY = ".docaf-angular-app";

const REQUIRED_PACKAGES = [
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeName(value: string): string {
  const cleaned = value.replace(/[^a-zA-Z0-9]+/g, " ").trim();
  const parts = cleaned.length ? cleaned.split(/\s+/) : ["Docs"];
  return parts
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("");
}

function pascal(value: string): string {
  const safe = safeName(value);
  return /^[0-9]/.test(safe) ? `Docs${safe}` : safe;
}

function isRenderablePlugin(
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

const CODE_IDENTIFIER_PATTERN = /^[_$A-Za-z][_$A-Za-z0-9]*$/;

function explicitRelative(from: string, target: string): string {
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
function deterministicRandom(seed: string): () => number {
  const digest = createHash("sha256").update(seed).digest();
  let value = digest.readUInt32BE(0);
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return (
    relative.length === 0 ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

/**
 * @description Options for the Angular docs build target.
 * @summary Allows tuning the Angular CLI build configuration (production or development),
 * overriding the root of the docaf package used to locate assets and generated sources, and
 * setting the timeout applied to spawned build processes.
 * @interface AngularDocsBuildTargetOptions
 * @memberOf module:docaf.build
 */
export interface AngularDocsBuildTargetOptions {
  /**
   * Angular CLI build configuration to invoke.
   *
   * Passed through to the spawned `ng build`; `"production"` (default) enables
   * optimizations and hashed bundles, `"development"` builds faster with source maps.
   */
  configuration?: "production" | "development";

  /**
   * Root of the installed `@decaf-ts/docaf` package.
   *
   * Used to locate bundled runtime assets and the for-angular toolchain. Defaults to
   * the package root resolved from the current working directory (or `DOCAF_PACKAGE_ROOT`).
   */
  packageRoot?: string;

  /**
   * Timeout applied to spawned `npm`/`ng` processes, in milliseconds.
   *
   * Defaults to 15 minutes; the build fails with a {@link DocsBuildError} when a
   * spawned process exceeds it.
   */
  installTimeoutMs?: number;
}

/**
 * @description Build target that renders the docs snapshot as a standalone Angular application.
 * @summary Implements the {@link DocsBuildTarget} lifecycle for the Angular renderer. During
 * validation it checks that the required Angular/Ionic/decaf packages are resolvable from the
 * project (falling back to the docaf install) and rejects cross-framework previews. During
 * preparation it reads the snapshot, scaffolds a throwaway Angular app under
 * `<output>/.docaf-angular-app` (angular.json, tsconfig, main.ts, root component, app config,
 * routes, index.html, styles, and a preview registry mapping component/preview keys to dynamic
 * loaders, with synthetic preview components generated for components that cannot be imported
 * directly), copies the snapshot and i18n assets into the app's public folder, and links
 * node_modules when possible. During the build it spawns the resolved `ng` binary, then copies
 * the produced `dist/browser` output back into the output directory, removing any stale files
 * except the app scaffold and the copied Storybook. Preparation also wires a project's prebuilt
 * `storybook-static` into the site, appends a generated "Theming" reference page, and injects a
 * boot skeleton that is removed once the Angular app boots. Errors are reported as
 * {@link DocsBuildError} diagnostics.
 *
 * Allowlisted plugins are bundled at build time rather than loaded at runtime: preparation copies
 * each plugin's static assets under `assets/plugins/<pluginId>`, merges its theme stylesheets and
 * locale namespaces into the generated app, and emits a generated `plugin-registry.ts` whose
 * `DOCS_ANGULAR_PLUGINS` object is provided to the application. Plugin pages become
 * {@link PageContribution}-driven routes and plugin panels reach the runtime registry, so the
 * resulting site stays static, AOT-compiled, and safe to open over `file://`.
 *
 * A plugin entry may be supplied in either of two formats: (a) a compiled Angular library, which
 * the generated registry imports statically, or (b) TypeScript source, whose file is added to the
 * generated `tsconfig.app.json` `include` so Angular AOT-compiles it with the app. Because no
 * runtime JIT compiler is shipped, every plugin component must be Angular-compiled through one of
 * those paths.
 * @class AngularDocsBuildTarget
 * @param {AngularDocsBuildTargetOptions} [options] Overrides for the build configuration,
 * package root, and spawned-process timeout.
 * @example
 * ```ts
 * const target = new AngularDocsBuildTarget({ configuration: "production" });
 * await target.validate(context);
 * await target.prepare(context);
 * const result = await target.build(context);
 * ```
 */
export class AngularDocsBuildTarget implements DocsBuildTarget {
  readonly id = "angular";
  readonly rendererFlavour = "angular";

  private readonly configuration: "production" | "development";
  private readonly packageRoot: string;
  private readonly installTimeoutMs: number;
  private snapshot?: DocsSnapshotV1;
  private customization?: {
    logo?: string;
    title?: string;
    navLinks: Array<{ label: string; url: string }>;
    trackingCode?: string;
    slogan?: string;
    css: string[];
  };
  /**
   * Allowlisted plugin host prepared by the CLI orchestrator, captured from
   * {@link DocsBuildContext.plugins} during {@link AngularDocsBuildTarget.prepare}.
   * Holds the resolved plugin packages plus their deterministic catalog; `undefined`
   * when no plugins are configured.
   */
  private pluginHost?: DocsPluginHostResult;
  /**
   * Source of the generated `plugin-registry.ts` module.
   *
   * Built by {@link AngularDocsBuildTarget.renderPluginRegistry} from the allowlisted
   * plugin packages and their catalog, then written into the scaffold by
   * {@link AngularDocsBuildTarget.writeProjectFiles}. Empty until preparation runs.
   */
  private pluginRegistrySource = "";
  /**
   * Stylesheet hrefs contributed by plugin themes.
   *
   * Collected from the catalog's theme contributions during
   * {@link AngularDocsBuildTarget.preparePluginResources}; relative hrefs point at assets
   * copied under `assets/plugins/<pluginId>`, and the list is appended to the site's
   * customization CSS so the generated `index.html` links the theme stylesheets.
   */
  private pluginThemeLinks: string[] = [];
  /**
   * Top-level output entry holding the copied Storybook catalog for the current build.
   *
   * Recorded by {@link AngularDocsBuildTarget.wireStorybook} as the first path segment of the
   * relative catalog copy location, and consulted by
   * {@link AngularDocsBuildTarget.copyDist} so its cleanup preserves that directory alongside
   * the historical literal `storybook` entry. `undefined` when no local catalog was copied, for
   * example when the project has no `storybook-static`, the configured prefix is remote, or the
   * base href yields no relative copy location.
   */
  private storybookCatalogTopLevel?: string;

  constructor(options: AngularDocsBuildTargetOptions = {}) {
    this.configuration = options.configuration ?? "production";
    this.packageRoot =
      options.packageRoot ?? resolveDocafPackageRoot(process.cwd());
    this.installTimeoutMs = options.installTimeoutMs ?? 15 * 60 * 1000;
  }

  /**
   * Validates that the environment can build the Angular docs application.
   *
   * Checks that every package in the target's required set (Angular, Ionic, and
   * `@decaf-ts/for-angular`) is resolvable from the project root, falling back to the docaf
   * package root, and rejects contexts that request cross-framework previews, which this
   * target does not support.
   * @param {DocsBuildContext} context - The build context to validate against.
   * @returns {Promise<void>} Resolves when the environment and preview configuration are supported.
   * @throws {DocsBuildError} When a required dependency cannot be resolved or cross-framework
   * previews are enabled.
   */
  async validate(context: DocsBuildContext): Promise<void> {
    await this.validateDependencies(context);
    await this.validatePreviews(context);
  }

  /**
   * Reads the snapshot and scaffolds the throwaway Angular application.
   *
   * Embeds the docs snapshot in the app's public assets as a single `snapshot.js` data script
   * (no separate `snapshot.json`) and emits the `en.js` i18n data script, both consumed by the
   * file-protocol runtime, writes the app scaffold (angular.json, tsconfig, main.ts, root component, app
   * config, routes, index.html, styles, preview registry with synthetic preview components),
   * copies i18n assets, and links `node_modules` into the scaffold when the project layout
   * allows it. The scaffold lives under `<output>/.docaf-angular-app`.
   *
   * When the context carries an allowlisted plugin host, preparation also runs the plugin steps
   * via {@link AngularDocsBuildTarget.preparePluginResources}: plugin static assets are copied to
   * `assets/plugins/<pluginId>`, theme stylesheets are registered for the generated
   * `index.html`, locale namespaces are merged into the `en.js` data script, the catalog is
   * written to `assets/plugins/plugins.json`, and a generated `plugin-registry.ts` is staged for
   * {@link AngularDocsBuildTarget.writeProjectFiles}.
   * @param {DocsBuildContext} context - The build context to prepare from.
   * @returns {Promise<void>} Resolves when the scaffold is ready for `build`.
   * @throws {DocsBuildError} When the snapshot is missing or invalid, or scaffold files
   * cannot be written.
   */
  async prepare(context: DocsBuildContext): Promise<void> {
    this.snapshot = await this.readSnapshot(context);
    this.pluginHost = context.plugins;
    const appDir = path.join(context.outputDirectory, APP_DIRECTORY);
    const srcDir = path.join(appDir, "src");
    const appSourceDir = path.join(srcDir, "app");
    const previewDirectory = path.join(appSourceDir, "previews");
    await fs.mkdir(previewDirectory, { recursive: true });
    await fs.mkdir(path.join(appDir, "public", "assets", "docs"), {
      recursive: true,
    });
    await fs.mkdir(path.join(appDir, "public", "assets", "i18n"), {
      recursive: true,
    });

    await this.wireStorybook(context, context.outputDirectory);
    this.addThemingPage();
    await this.writeDataScript(
      path.join(appDir, "public", "assets", "docs", "snapshot.js"),
      "__DOCAF_DOCS_SNAPSHOT__",
      this.snapshot
    );
    await this.writePageIndexData(appDir);
    const requireFromProject = createRequire(
      path.join(context.projectRoot, "package.json")
    );
    const requireFromPackage = createRequire(
      path.join(this.packageRoot, "package.json")
    );
    const forAngularRoot = path.dirname(
      this.resolveDependency(
        requireFromProject,
        requireFromPackage,
        "@decaf-ts/for-angular"
      )
    );
    await fs.copyFile(
      path.join(forAngularRoot, "assets", "i18n", "en.json"),
      path.join(appDir, "public", "assets", "i18n", "en.json")
    );
    const baseTranslations = JSON.parse(
      await fs.readFile(
        path.join(forAngularRoot, "assets", "i18n", "en.json"),
        "utf8"
      )
    );

    this.customization = await this.prepareCustomization(context, appDir);
    const pluginTranslations = await this.preparePluginResources(
      appDir,
      appSourceDir
    );
    await this.writeDataScript(
      path.join(appDir, "public", "assets", "i18n", "en.js"),
      "__DOCAF_DOCS_I18N__",
      { en: { ...baseTranslations, ...pluginTranslations } }
    );
    await this.writeProjectFiles(context, appDir, srcDir, appSourceDir);
    await this.writePreviewModules(
      context,
      appSourceDir,
      previewDirectory
    );
    await this.ensureDependencies(appDir);
  }

  /**
   * Stages the allowlisted plugins into the generated Angular application.
   *
   * Works from the captured {@link AngularDocsBuildTarget.pluginHost}; when it is absent the
   * method is a no-op that returns no translations. For every plugin (sorted by manifest id for
   * determinism) it copies the catalog's static, non-remote assets from the plugin package into
   * the app's `public` tree using each asset's `target` path, records the catalog's theme
   * stylesheets in {@link AngularDocsBuildTarget.pluginThemeLinks} (resolving relative asset
   * references to their copied `target`), and deep-merges the locale files of each contribution
   * into the namespace-keyed `translations` result. The full catalog is written to
   * `assets/plugins/plugins.json`, the theme links are appended to the customization CSS, and
   * {@link AngularDocsBuildTarget.renderPluginRegistry} produces the registry source stored in
   * {@link AngularDocsBuildTarget.pluginRegistrySource}.
   * @param {string} appDir - Root of the scaffolded Angular app.
   * @param {string} appSourceDir - The app's `src/app` directory, used to compute relative
   * plugin import specifiers.
   * @returns {Promise<Record<string, unknown>>} Locale namespaces keyed by namespace, ready to
   * merge into the generated `en.js` translation payload.
   */
  private async preparePluginResources(
    appDir: string,
    appSourceDir: string
  ): Promise<Record<string, unknown>> {
    this.pluginThemeLinks = [];
    this.pluginRegistrySource = "";
    const host = this.pluginHost;
    const plugins = [...(host?.plugins ?? [])].sort((left, right) =>
      left.manifest.id.localeCompare(right.manifest.id)
    );
    const catalog = host?.catalog;
    const byId = new Map(
      plugins.map((plugin) => [plugin.manifest.id, plugin])
    );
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
      this.pluginThemeLinks = themeLinks;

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

      await this.writeJson(path.join(assetsRoot, "plugins.json"), catalog);
    }

    if (this.customization) {
      for (const link of this.pluginThemeLinks) {
        if (!this.customization.css.includes(link)) {
          this.customization.css.push(link);
        }
      }
    }

    this.pluginRegistrySource = this.renderPluginRegistry(
      plugins,
      catalog,
      appSourceDir
    );
    return translations;
  }

  /**
   * Generates the source of the scaffold's `plugin-registry.ts` module.
   *
   * Emits a TypeScript module that imports each allowlisted plugin package as a namespace, then
   * re-exports a single `DOCS_ANGULAR_PLUGINS` object. That object exposes the catalog's `panels`,
   * `pages`, `theme`, and `locales` contributions and a `components` map built from every
   * function exported by a plugin (keyed by both `<pluginId>:<name>` and plain `<name>`), so the
   * generated routes and runtime registry can resolve plugin pages and panels statically. With no
   * plugins the module exports an empty registry constant. The emitted code is marked
   * `@ts-nocheck` because it imports arbitrary plugin entrypoints.
   * @param {readonly DocsPluginPackage[]} plugins - Allowlisted plugin packages, already sorted
   * by manifest id.
   * @param {DocsPluginHostResult["catalog"] | undefined} catalog - The deterministic contribution
   * catalog; when absent an empty catalog is emitted.
   * @param {string} appSourceDir - The app's `src/app` directory, used to compute plugin import
   * specifiers.
   * @returns {string} The generated module source, written later by
   * {@link AngularDocsBuildTarget.writeProjectFiles}.
   */
  private renderPluginRegistry(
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
          this.pluginImportSpec(plugin, appSourceDir)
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
   * Computes the module specifier used to import a plugin from the generated registry.
   *
   * Path-like specs (local directories, `file:` URLs, or absolute paths, as classified by
   * {@link isPluginPathSpec}) resolve to an explicit relative specifier pointing at the plugin's
   * resolved entry file inside the scaffold; package specs are emitted verbatim as the package
   * name so Angular's AOT build resolves them from `node_modules`.
   * @param {DocsPluginPackage} plugin - Resolved plugin package to import.
   * @param {string} appSourceDir - The app's `src/app` directory the relative specifier is
   * resolved from.
   * @returns {string} The import specifier for the generated `plugin-registry.ts`.
   */
  private pluginImportSpec(
    plugin: DocsPluginPackage,
    appSourceDir: string
  ): string {
    if (isPluginPathSpec(plugin.spec)) {
      return explicitRelative(appSourceDir, plugin.entryPath);
    }
    return plugin.packageName;
  }

  /**
   * Builds the scaffolded Angular application and publishes the browser output.
   *
   * Spawns the resolved `ng build` with the configured build configuration inside the
   * scaffold, then applies the file-protocol-safe post-processing: rebundles the runtime chunks
   * as classic (non-module) scripts, converts the snapshot/i18n payloads into plain data
   * scripts, injects the history-shim needed for hash routing under `file://`, and rewrites the
   * static `index.html` (relative base href, classic script tags, no module preload hints).
   * Finally the produced `dist/browser` output is copied into `context.outputDirectory`, and
   * the collected warnings are returned with the result.
   * @param {DocsBuildContext} context - The build context to build with.
   * @returns {Promise<DocsBuildResult>} The generated files, duration, and warnings; the
   * `outputDirectory` is the context's, not the scaffold's.
   * @throws {DocsBuildError} When the Angular build fails, exceeds the configured timeout, or
   * the produced output cannot be copied.
   */
  async build(context: DocsBuildContext): Promise<DocsBuildResult> {
    const started = Date.now();
    const appDir = path.join(context.outputDirectory, APP_DIRECTORY);
    const distDir = path.join(appDir, "dist", "browser");
    const ngBin = this.resolveNgBinary();
    const warnings: string[] = [];
    await this.run(ngBin, ["build", "--configuration", this.configuration], appDir, warnings);

    await this.bundleClassicScripts(distDir);
    await this.rewriteStaticIndex(context, distDir);
    await this.emitStaticPages(context, distDir);

    const files = await this.copyDist(distDir, context.outputDirectory);
    return {
      targetId: this.id,
      rendererFlavour: this.rendererFlavour,
      outputDirectory: context.outputDirectory,
      files,
      durationMs: Date.now() - started,
      warnings,
    };
  }

  private async validateDependencies(context: DocsBuildContext): Promise<void> {
    const requireFromProject = createRequire(
      path.join(context.projectRoot, "package.json")
    );
    const requireFromPackage = createRequire(
      path.join(this.packageRoot, "package.json")
    );
    const missing: string[] = [];
    for (const dependency of REQUIRED_PACKAGES) {
      try {
        requireFromProject.resolve(`${dependency}/package.json`);
        continue;
      } catch {
        // Fall back to the docaf install, which owns the Angular toolchain.
      }
      try {
        requireFromPackage.resolve(`${dependency}/package.json`);
      } catch {
        missing.push(dependency);
      }
    }
    if (missing.length) {
      throw new DocsBuildError(
        missing.map((dependency) => ({
          severity: "error" as const,
          code: "DOCS_ANGULAR_DEPENDENCY",
          message: `The Angular docs target requires "${dependency}" in ${context.projectRoot}. Install it before building.`,
        }))
      );
    }
  }

  private async validatePreviews(context: DocsBuildContext): Promise<void> {
    const snapshot = await this.readSnapshot(context);
    const unsupported = snapshot.tables.componentPreviews.filter(
      (preview) =>
        preview.framework &&
        preview.framework !== "angular" &&
        preview.framework !== "unknown"
    );
    if (unsupported.length) {
      throw new DocsBuildError(
        unsupported.map((preview) => ({
          severity: "error" as const,
          code: "DOCS_CROSS_FRAMEWORK_PREVIEW",
          message: `Preview "${preview.uid}" targets "${preview.framework}". The Angular target can only render Angular previews natively; configure an isolated preview runtime instead of silently skipping it.`,
        }))
      );
    }
  }

  /**
   * @description Adds the generated "Theming" reference page to the snapshot
   * when it is not already present.
   * @summary Registers the page, its markdown section, route, navigation item,
   * and search entry so the shipped theme contract and semantic tokens are
   * discoverable in the generated site.
   */
  private addThemingPage(): void {
    const snapshot = this.snapshot;
    if (!snapshot) return;
    const pageUid = "page:theming";
    if (snapshot.tables.pages.some((page) => page.uid === pageUid)) return;
    const content = [
      "Docaf themes are token manifests, not selector patches. Every themed value is declared once and resolved through three tiers.",
      "",
      "## Token tiers",
      "",
      "| Tier | Examples | Owned by |",
      "| --- | --- | --- |",
      "| Primitive | `--docaf-color-blue-600`, `--docaf-space-4`, `--docaf-radius-2` | Core |",
      "| Semantic | `--docs-bg`, `--docs-text`, `--docs-accent`, `--docs-surface`, `--docs-border` | Theme |",
      "| Component | `--docs-header-height`, `--docs-preview-stage-bg`, `--docs-code-bg`, `--docs-focus-ring` | Component + theme |",
      "",
      "## Semantic tokens",
      "",
      "| Token | Purpose |",
      "| --- | --- |",
      "| `--docs-bg` | Page background |",
      "| `--docs-surface` | Raised or muted panels |",
      "| `--docs-border` | Default borders |",
      "| `--docs-text` | Body text |",
      "| `--docs-text-strong` | Headings |",
      "| `--docs-muted` | Secondary text |",
      "| `--docs-accent` | Links, actions and focus |",
      "| `--docs-accent-soft` | Accent tint |",
      "| `--docs-code-bg` | Code blocks |",
      "| `--docs-focus-ring` | Keyboard focus ring |",
      "",
      "## Shipped themes",
      "",
      "| `data-theme` | Colour scheme | Notes |",
      "| --- | --- | --- |",
      "| `light` | light | Default light theme |",
      "| `dark` | dark | Night theme, also follows `prefers-color-scheme` |",
      "| `solar` | light | Warm, high-readability theme |",
      "| `contrast` | dark | High-contrast black and yellow theme |",
      "",
      "The selected theme is persisted under `localStorage(\"docs-theme\")`. Plugins can add a theme by contributing a stylesheet that maps the semantic tier onto primitives.",
    ].join("\n");
    const sectionUid = "section:theming:tokens";
    snapshot.tables.sections.push({
      uid: sectionUid,
      pageUid,
      key: "tokens",
      kind: "markdown",
      title: "Design tokens",
      content,
      order: 0,
      navigationUid: "navigation:main",
      docletUids: [],
    } as (typeof snapshot.tables.sections)[number]);
    snapshot.tables.pages.push({
      uid: pageUid,
      title: "Theming",
      kind: "page",
      route: "/theming",
      layoutId: "layout:docs.layout.page",
      routeId: "route:/theming",
      navigationUid: "navigation:main",
      order: 0,
      docletUids: [],
      sectionUids: [sectionUid],
    } as (typeof snapshot.tables.pages)[number]);
    snapshot.tables.routes.push({
      uid: "route:/theming",
      route: "/theming",
      pageUid,
      kind: "page",
      name: "Theming",
      legacyRoutes: [],
    } as (typeof snapshot.tables.routes)[number]);
    const root = snapshot.tables.navigation.find(
      (item) => item.kind === "root"
    );
    if (root && !snapshot.tables.navigation.some((item) => item.uid === "navigation-item:main:theming")) {
      snapshot.tables.navigation.push({
        uid: "navigation-item:main:theming",
        navigationUid: "navigation:main",
        label: "Theming",
        kind: "page",
        route: "/theming",
        order: 9000,
        parentUid: root.uid,
        childUids: [],
      } as (typeof snapshot.tables.navigation)[number]);
      root.childUids = [...(root.childUids ?? []), "navigation-item:main:theming"];
    }
    snapshot.tables.search.push({
      uid: "search:theming",
      name: "Theming",
      longname: "Theming",
      kind: "tutorial",
      summary: "Theme contract, semantic tokens and shipped themes.",
      route: "/theming",
      rank: 100,
      tokens: ["theming", "theme", "tokens", "design", "light", "dark", "solar", "contrast"],
    } as (typeof snapshot.tables.search)[number]);
  }

  /**
   * @description Copies a project's prebuilt Storybook into the generated site
   * and points storybook previews at the copied `iframe.html`.
   * @summary No-op when the project has no `storybook-static` directory. The
   * iframe URL honors the configured base href so the storybook works over
   * `file://` and under a sub-path.
   * @param {DocsBuildContext} context - the active build context.
   * @param {string} outputDirectory - the site output directory.
   * @returns {Promise<void>} resolves when the storybook is wired.
   */
  private async wireStorybook(
    context: DocsBuildContext,
    outputDirectory: string
  ): Promise<void> {
    const snapshot = this.snapshot;
    if (!snapshot) return;
    this.storybookCatalogTopLevel = undefined;
    const staticDir = path.join(context.projectRoot, "storybook-static");
    let available = false;
    try {
      available = (await fs.stat(staticDir)).isDirectory();
    } catch {
      available = false;
    }
    if (!available) return;
    const baseHref = context.config.output?.baseHref ?? "./";
    const configured = this.storybookBasePath(context.config);
    const defaultPrefix = /^(\.\/|\/|[a-z]+:)/i.test(baseHref)
      ? `${baseHref.replace(/\/?$/, "/")}storybook`
      : "storybook";
    const { prefix, copyRelative } = this.resolveStorybookPrefix(
      configured,
      defaultPrefix
    );
    const copyDirectory = copyRelative
      ? path.join(outputDirectory, copyRelative)
      : undefined;
    for (const preview of snapshot.tables.componentPreviews) {
      if (preview.kind !== "storybook" || preview.iframeUrl) continue;
      const id = preview.entry;
      if (!id) continue;
      preview.iframeUrl = `${prefix.replace(
        /\/?$/,
        "/"
      )}iframe.html?id=${encodeURIComponent(id)}&viewMode=story`;
    }
    if (copyDirectory && copyRelative) {
      await fs.cp(staticDir, copyDirectory, {
        recursive: true,
        force: true,
      });
      this.storybookCatalogTopLevel = copyRelative.split("/")[0];
    }
  }

  /**
   * @description Resolves the Storybook URL prefix and the relative catalog copy location.
   * @summary Decides the iframe URL prefix for storybook previews together with the relative
   * directory the prebuilt catalog is copied to, keeping both consistent. An unset configured
   * prefix keeps the historical `<baseHref>/storybook` behaviour derived from `defaultPrefix`,
   * an `http(s)://` URL is returned verbatim as a remote prefix with no local copy, and any
   * other value is sanitised into a safe relative path (an absolute path keeps its leading `/`
   * in the URL prefix while the copied directory stays relative).
   * @param {string | undefined} configured - The configured Storybook base path, or `undefined`
   * to keep the default prefix.
   * @param {string} defaultPrefix - The historical prefix derived from the output `baseHref`.
   * @returns {{ prefix: string; copyRelative?: string }} The iframe URL prefix and, for local
   * catalogs, the relative directory to copy the prebuilt Storybook into; `copyRelative` is
   * `undefined` for remote prefixes.
   */
  private resolveStorybookPrefix(
    configured: string | undefined,
    defaultPrefix: string
  ): { prefix: string; copyRelative?: string } {
    if (!configured) {
      return {
        prefix: defaultPrefix,
        copyRelative: this.localStorybookRelative(defaultPrefix),
      };
    }
    if (/^https?:\/\//i.test(configured)) {
      return { prefix: configured };
    }
    const sanitized = this.sanitizeStorybookRelative(configured);
    if (!sanitized) {
      return {
        prefix: defaultPrefix,
        copyRelative: this.localStorybookRelative(defaultPrefix),
      };
    }
    return {
      prefix: /^\//.test(configured) ? `/${sanitized}` : sanitized,
      copyRelative: sanitized,
    };
  }

  /**
   * @description Maps a Storybook prefix to a safe relative catalog copy path.
   * @summary Returns `undefined` for remote `http(s)://` prefixes, which are not copied
   * locally, and otherwise normalises the prefix with
   * {@link AngularDocsBuildTarget.sanitizeStorybookRelative}, returning `undefined` when the
   * sanitised result is empty.
   * @param {string} prefix - The Storybook URL prefix to inspect.
   * @returns {string | undefined} The relative copy directory, or `undefined` when the prefix is
   * remote or sanitises to an empty path.
   */
  private localStorybookRelative(prefix: string): string | undefined {
    if (/^https?:\/\//i.test(prefix)) return undefined;
    return this.sanitizeStorybookRelative(prefix) || undefined;
  }

  /**
   * @description Normalises a Storybook prefix into a safe relative path.
   * @summary Strips a leading `./` or `/`, drops empty and `.` segments, and clamps `..`
   * traversal by popping the accumulated segments, so a configured prefix can never escape the
   * output directory.
   * @param {string} prefix - The raw Storybook prefix to normalise.
   * @returns {string} The sanitised relative path, or an empty string when no segment survives.
   */
  private sanitizeStorybookRelative(prefix: string): string {
    const segments: string[] = [];
    const stripped = prefix.replace(/^\.?\//, "");
    for (const segment of stripped.split("/")) {
      if (!segment || segment === ".") continue;
      if (segment === "..") {
        segments.pop();
        continue;
      }
      segments.push(segment);
    }
    return segments.join("/");
  }

  /**
   * @description Resolves the configurable Storybook URL prefix.
   * @summary Accepts `output.storybookBasePath` or `storybook.basePath`; the
   * value is used verbatim as the story URL prefix (relative path, absolute
   * path, or https URL). When unset the target keeps the historical
   * `<baseHref>/storybook` behaviour.
   * @param {DocsBuildContext["config"]} config - the active docs configuration.
   * @returns {string | undefined} the configured prefix, or undefined.
   */
  private storybookBasePath(
    config: DocsBuildContext["config"]
  ): string | undefined {
    const output = config.output as
      | { storybookBasePath?: unknown }
      | undefined;
    const storybook = (config as { storybook?: { basePath?: unknown } })
      .storybook;
    const value = output?.storybookBasePath ?? storybook?.basePath;
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    return trimmed.length ? trimmed : undefined;
  }

  private async readSnapshot(
    context: DocsBuildContext
  ): Promise<DocsSnapshotV1> {
    if (this.snapshot) return this.snapshot;
    let raw: string;
    try {
      raw = await fs.readFile(context.snapshotPath, "utf8");
    } catch (error) {
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCS_SNAPSHOT_MISSING",
          message: `Cannot read docs snapshot at ${context.snapshotPath}: ${
            (error as Error).message
          }`,
        },
      ]);
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      validateDocsSnapshot(parsed);
      this.snapshot = parsed;
    } catch (error) {
      if (error instanceof DocsSnapshotValidationError) {
        throw new DocsBuildError([
          {
            severity: "error",
            code: "DOCS_SNAPSHOT_INVALID",
            message: `Docs snapshot at ${context.snapshotPath} failed validation: ${error.message}`,
          },
        ]);
      }
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCS_SNAPSHOT_INVALID",
          message: `Docs snapshot at ${context.snapshotPath} is not valid JSON: ${
            (error as Error).message
          }`,
        },
      ]);
    }
    return this.snapshot;
  }

  private async prepareCustomization(
    context: DocsBuildContext,
    appDir: string
  ): Promise<{
    logo?: string;
    title?: string;
    navLinks: Array<{ label: string; url: string }>;
    trackingCode?: string;
    slogan?: string;
    css: string[];
  }> {
    const config = context.config.customization ?? {};
    const publicDir = path.join(appDir, "public");
    await fs.mkdir(publicDir, { recursive: true });
    let logo = config.logo;
    if (logo) {
      const candidate = path.isAbsolute(logo)
        ? logo
        : path.resolve(context.projectRoot, logo);
      if (existsSync(candidate)) {
        const stat = await fs.stat(candidate);
        if (stat.isFile()) {
          const fileName = path.basename(candidate);
          await fs.copyFile(candidate, path.join(publicDir, fileName));
          logo = fileName;
        }
      }
    }
    if (!logo) {
      const iconSource = path.join(
        this.packageRoot,
        "assets",
        "decaf-icon.png"
      );
      if (existsSync(iconSource)) {
        await fs.copyFile(iconSource, path.join(publicDir, "favicon.png"));
        logo = "favicon.png";
      }
    }
    for (const entry of config.staticFiles ?? []) {
      const candidate = path.isAbsolute(entry)
        ? entry
        : path.resolve(context.projectRoot, entry);
      if (!existsSync(candidate)) continue;
      const target = path.join(publicDir, path.basename(candidate));
      await fs.rm(target, { recursive: true, force: true });
      await fs.cp(candidate, target, { recursive: true });
    }
    const css: string[] = [];
    for (const [index, entry] of (config.css ?? []).entries()) {
      if (/^https?:\/\//i.test(entry)) {
        if (!/^https:\/\//i.test(entry)) {
          throw new DocsBuildError([
            {
              severity: "error",
              code: "DOCAF_CONFIG_CUSTOMIZATION",
              message: `--css URL "${entry}" must use https.`,
            },
          ]);
        }
        css.push(entry);
        continue;
      }
      const candidate = path.isAbsolute(entry)
        ? entry
        : path.resolve(context.projectRoot, entry);
      if (!existsSync(candidate) || !(await fs.stat(candidate)).isFile()) {
        throw new DocsBuildError([
          {
            severity: "error",
            code: "DOCAF_CONFIG_CUSTOMIZATION",
            message: `--css file "${entry}" does not exist.`,
          },
        ]);
      }
      const base = path.basename(candidate);
      const fileName = css.includes(base) ? `docs-theme-${index}-${base}` : base;
      await fs.copyFile(candidate, path.join(publicDir, fileName));
      css.push(fileName);
    }
    return {
      logo,
      title: config.title,
      navLinks: config.navLinks ?? [],
      trackingCode: config.trackingCode,
      slogan: chooseSlogan(
        context.projectRoot,
        deterministicRandom(
          `${context.config.project?.name ?? ""}:${
            context.config.project?.version ?? ""
          }`
        )
      ),
      css,
    };
  }

  private storybookOrigins(config: DocsBuildContext["config"]): string[] {
    const storybook = (
      config as { storybook?: { origins?: unknown } }
    ).storybook;
    const origins = storybook?.origins;
    if (!Array.isArray(origins)) return [];
    const normalized: string[] = [];
    for (const origin of origins) {
      if (typeof origin !== "string" || !origin.trim().length) continue;
      try {
        normalized.push(new URL(origin.trim()).origin);
      } catch {
        // Ignore malformed origins; the runtime falls back safely.
      }
    }
    return normalized;
  }

  /**
   * Writes the generated Angular application sources into the scaffold.
   *
   * Emits `angular.json`, the tsconfig and package manifests, `main.ts`, the root component,
   * the application config, the router configuration, `index.html`, and the stylesheet. The app
   * config provides the generated `DOCS_ANGULAR_PLUGINS` object under the
   * `DOCS_ANGULAR_PLUGINS` injection token alongside the preview and runtime providers, and the
   * routes prepend one {@link PageContribution}-driven route per plugin page (resolving each
   * page's component from the generated component map) before the catch-all docs host route. The
   * plugin registry produced by {@link AngularDocsBuildTarget.renderPluginRegistry} is written to
   * `plugin-registry.ts`, falling back to an empty registry when no plugins were staged.
   * @param {DocsBuildContext} context - The build context (project metadata, output base href).
   * @param {string} appDir - Root of the scaffolded Angular app.
   * @param {string} srcDir - The app's `src` directory.
   * @param {string} appSourceDir - The app's `src/app` directory.
   * @returns {Promise<void>} Resolves when every scaffold source file has been written.
   */
  private async writeProjectFiles(
    context: DocsBuildContext,
    appDir: string,
    srcDir: string,
    appSourceDir: string
  ): Promise<void> {
    const snapshot = await this.readSnapshot(context);
    const projectName =
      snapshot.project.name || context.config.project?.name || "Documentation";
    const customization = this.customization ?? { navLinks: [], css: [] };
    const siteTitle = customization.title || projectName;
    const baseHref = context.config.output?.baseHref ?? "./";
    const sourceRoot = path.join(this.packageRoot, "src");
    const hasSource = existsSync(path.join(sourceRoot, "index.ts"));
    const libraryRoot = hasSource
      ? sourceRoot
      : path.join(this.packageRoot, "lib", "esm");
    const extension = hasSource ? ".ts" : ".js";
    const requireFromProject = createRequire(
      path.join(context.projectRoot, "package.json")
    );
    const requireFromPackage = createRequire(
      path.join(this.packageRoot, "package.json")
    );
    const angularScopeRoot = path.dirname(
      path.dirname(
        this.resolveDependency(
          requireFromProject,
          requireFromPackage,
          "@angular/core"
        )
      )
    );
    const stagedForAngular = await this.stageLinkedForAngular(
      appDir,
      requireFromProject,
      requireFromPackage
    );
    const paths: Record<string, string[]> = {
      "@decaf-ts/docaf": [
        explicitRelative(appDir, path.join(libraryRoot, `index${extension}`)),
      ],
      "@decaf-ts/docaf/ui": [
        explicitRelative(appDir, path.join(libraryRoot, "ui", `index${extension}`)),
      ],
      "@decaf-ts/docaf/for-angular": [
        explicitRelative(
          appDir,
          path.join(libraryRoot, "for-angular", `index${extension}`)
        ),
      ],
      "@angular/*": [
        explicitRelative(appDir, path.join(angularScopeRoot, "*")),
      ],
    };
    if (stagedForAngular) {
      paths["@decaf-ts/for-angular"] = [
        explicitRelative(appDir, stagedForAngular),
      ];
    }

    const angularJson = {
      version: 1,
      projects: {
        "docs-app": {
          projectType: "application",
          root: "",
          sourceRoot: "src",
          architect: {
            build: {
              builder: "@angular/build:application",
              options: {
                outputPath: "dist",
                index: "src/index.html",
                browser: "src/main.ts",
                polyfills: ["zone.js"],
                tsConfig: "tsconfig.app.json",
                inlineStyleLanguage: "css",
                assets: [{ glob: "**/*", input: "public" }],
                styles: ["src/styles.css"],
                scripts: [],
              },
              configurations: {
                production: {
                  budgets: [
                    {
                      type: "initial",
                      maximumWarning: "3mb",
                      maximumError: "8mb",
                    },
                  ],
                  outputHashing: "all",
                },
                development: {
                  optimization: false,
                  extractLicenses: false,
                  sourceMap: true,
                },
              },
              defaultConfiguration: "production",
            },
          },
        },
      },
    };
    await this.writeJson(path.join(appDir, "angular.json"), angularJson);

    /**
     * Relative paths of plugin entries authored as TypeScript source, appended to the generated
     * `tsconfig.app.json` `include` so Angular AOT-compiles them alongside the app. Only `.ts` and
     * `.tsx` entries are collected; compiled JavaScript entries resolve through their registry
     * import specifier instead. Each entry is resolved through `realpath` before being made
     * relative to the generated app directory, so locally installed plugins reached through a
     * symlink (for example via `npm link` or a workspace) contribute their real source location,
     * ensuring Angular compiles the same file the host loaded.
     */
    const pluginTypeScriptIncludes = (this.pluginHost?.plugins ?? [])
      .filter((plugin) =>
        isRenderablePlugin(plugin, this.pluginHost?.catalog)
      )
      .map((plugin) => plugin.entryPath)
      .filter((entryPath) => /\.tsx?$/.test(entryPath))
      .map((entryPath) => {
        let resolved = entryPath;
        try {
          resolved = realpathSync(entryPath);
        } catch {
          resolved = entryPath;
        }
        return path.relative(appDir, resolved).split(path.sep).join("/");
      });
    const tsconfig = {
      compileOnSave: false,
      compilerOptions: {
        ignoreDeprecations: "6.0",
        baseUrl: ".",
        outDir: "./out-tsc",
        strict: false,
        noImplicitAny: false,
        noImplicitOverride: false,
        skipLibCheck: true,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        useDefineForClassFields: false,
        target: "ES2022",
        module: "ES2022",
        moduleResolution: "bundler",
        lib: ["ES2022", "DOM", "DOM.Iterable"],
        paths,
        allowSyntheticDefaultImports: true,
        esModuleInterop: true,
        resolveJsonModule: true,
        allowJs: true,
        importHelpers: true,
      },
      angularCompilerOptions: {
        strictTemplates: false,
        strictInjectionParameters: false,
        fullTemplateTypeCheck: false,
      },
      include: ["src/**/*.ts", ...pluginTypeScriptIncludes],
    };
    await this.writeJson(path.join(appDir, "tsconfig.app.json"), tsconfig);

    const packageJson = {
      name: "decaf-docs-angular-app",
      version: "0.0.0",
      private: true,
      type: "module",
      scripts: {
        build: "ng build",
      },
    };
    await this.writeJson(path.join(appDir, "package.json"), packageJson);

    const main = `import "zone.js";
import { bootstrapApplication } from "@angular/platform-browser";
import { Logging } from "@decaf-ts/logging";
import { DocsRootComponent } from "./app/docs-root.component";
import { appConfig } from "./app/app.config";

const root = document.querySelector("docs-root");
root
  ?.querySelectorAll(".docs-boot-skeleton, [data-docs-static-page]")
  .forEach((node) => node.remove());

bootstrapApplication(DocsRootComponent, appConfig).catch((error) => {
  Logging.for("decaf docs app").fatal(error);
});
`;
    await this.write(path.join(srcDir, "main.ts"), main);

    const rootComponent = `import { Component } from "@angular/core";
import { RouterOutlet } from "@angular/router";

@Component({
  selector: "docs-root",
  standalone: true,
  imports: [RouterOutlet],
  template: '<router-outlet></router-outlet>',
})
export class DocsRootComponent {}
`;
    await this.write(path.join(appSourceDir, "docs-root.component.ts"), rootComponent);

    const runtimeFile = `import { ApplicationConfig, provideZoneChangeDetection } from "@angular/core";
import {
  RouteReuseStrategy,
  provideRouter,
  withHashLocation,
  withInMemoryScrolling,
} from "@angular/router";
import { TranslateLoader } from "@ngx-translate/core";
import { of } from "rxjs";
import { provideIonicAngular, IonicRouteStrategy } from "@ionic/angular";
import { provideDecafI18nConfig } from "@decaf-ts/for-angular";
import {
  DOCS_ANGULAR_PLUGINS as DOCS_ANGULAR_PLUGINS_TOKEN,
  DOCS_ANGULAR_PREVIEWS,
  DocsAngularRuntime,
} from "@decaf-ts/docaf/for-angular";
import { DOCS_ANGULAR_PLUGINS } from "./plugin-registry";
import { routes } from "./app.routes";
import { DOCS_PREVIEWS } from "./preview-registry";

function translations(): Record<string, any> {
  return ((globalThis as any).__DOCAF_DOCS_I18N__ ?? {}) as Record<string, any>;
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideIonicAngular({ mode: "md" }),
    provideZoneChangeDetection({ eventCoalescing: true }),
    { provide: RouteReuseStrategy, useClass: IonicRouteStrategy },
    provideRouter(
      routes,
      withHashLocation(),
      withInMemoryScrolling({ anchorScrolling: "enabled" })
    ),
    provideDecafI18nConfig({ fallbackLang: "en", lang: "en" }, [], false, false),
    {
      provide: TranslateLoader,
      useFactory: () => ({
        getTranslation: (lang: string) =>
          of((translations()[lang] ?? translations()["en"] ?? {}) as object),
      }),
    },
    { provide: DOCS_ANGULAR_PREVIEWS, useValue: DOCS_PREVIEWS },
    {
      provide: DOCS_ANGULAR_PLUGINS_TOKEN,
      useValue: DOCS_ANGULAR_PLUGINS,
    },
    {
      provide: DocsAngularRuntime,
      useFactory: () => {
        const runtime = new DocsAngularRuntime(DOCS_PREVIEWS as any);
        (globalThis as any).__DOCAF_DOCS_RUNTIME__ = runtime;
        return runtime;
      },
    },
  ],
};
`;
    await this.write(path.join(appSourceDir, "app.config.ts"), runtimeFile);

    const routesFile = `// @ts-nocheck
import { Routes } from "@angular/router";
import { DocsPageHostComponent } from "@decaf-ts/docaf/for-angular";
import { DOCS_ANGULAR_PLUGINS } from "./plugin-registry";

function docsPagePath(value: string): string {
  return String(value ?? "").replace(/^\\/+/, "").replace(/\\/+$/, "");
}

const pluginRoutes = (DOCS_ANGULAR_PLUGINS.pages ?? [])
  .map((page) => {
    const name = page.component ?? page.id;
    const component =
      (page.pluginId
        ? DOCS_ANGULAR_PLUGINS.components[page.pluginId + ":" + name]
        : undefined) ?? DOCS_ANGULAR_PLUGINS.components[name];
    return component
      ? { path: docsPagePath(page.path), component }
      : undefined;
  })
  .filter((route) => Boolean(route));

export const routes: Routes = [
  ...pluginRoutes,
  { path: "**", component: DocsPageHostComponent },
];
`;
    await this.write(path.join(appSourceDir, "app.routes.ts"), routesFile);
    await this.write(
      path.join(appSourceDir, "plugin-registry.ts"),
      this.pluginRegistrySource ||
        "// @ts-nocheck\nexport const DOCS_ANGULAR_PLUGINS = { panels: [], pages: [], theme: [], locales: [], components: {} };\n"
    );

    const storybookOrigins = this.storybookOrigins(context.config);
    const repositoryUrl = await this.projectRepository(context);
    const indexHtml = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(siteTitle)}</title>
    <base href="${escapeHtml(baseHref)}" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <link rel="icon" type="image/png" href="favicon.png" />
    <meta name="description" content="${escapeHtml(
      siteTitle
    )} documentation" />
    <script>
      globalThis.process = globalThis.process || {
        env: { NODE_ENV: "production" },
      };
      globalThis.__DOCAF_DOCS_CONFIG__ = ${JSON.stringify({
        logo: customization.logo ?? null,
        title: siteTitle,
        navLinks: customization.navLinks,
        ...(customization.slogan ? { slogan: customization.slogan } : {}),
        ...(storybookOrigins.length ? { storybookOrigins } : {}),
        version: snapshot.project.version,
        buildId: snapshot.build.id,
        sourceRevision: snapshot.build.sourceRevision,
        ...(repositoryUrl ? { repositoryUrl } : {}),
      }).replace(/</g, "\\u003c")};
    </script>
    <script>
      (function () {
        try {
          var stored = globalThis.localStorage.getItem("docs-theme");
          if (stored && /^[a-z0-9-]+$/i.test(stored)) {
            document.documentElement.setAttribute("data-theme", stored);
          }
        } catch (error) {
          // Storage can be unavailable on file:// and in private contexts.
        }
      })();
    </script>
    ${customization.trackingCode ?? ""}
    <style>
      .docs-boot-skeleton { position: fixed; inset: 0; z-index: 300; display: grid; grid-template-rows: auto 1fr; background: var(--docs-bg, #fff); color: var(--docs-text, #1b232d); font-family: system-ui, sans-serif; }
      .docs-boot-skeleton[hidden] { display: none; }
      .docs-boot-bar { display: flex; align-items: center; gap: .75rem; min-height: 3.5rem; padding: .35rem 1.5rem; border-bottom: 1px solid #e3e6eb; }
      .docs-boot-logo { width: 1.9rem; height: 1.9rem; border-radius: 6px; background: #1f5fbf; color: #fff; display: grid; place-items: center; font-weight: 700; font-size: .8rem; }
      .docs-boot-line { height: .7rem; border-radius: 999px; background: #eef1f5; }
      .docs-boot-body { display: grid; grid-template-columns: 15rem minmax(0,1fr) 13rem; gap: 2rem; padding: 1.5rem; max-width: 96rem; width: 100%; margin: 0 auto; box-sizing: border-box; }
      .docs-boot-side, .docs-boot-main, .docs-boot-aside { display: grid; align-content: start; gap: .65rem; }
      .docs-boot-main { max-width: 72ch; }
      .docs-boot-main .docs-boot-line:nth-child(1) { height: 2.2rem; width: 70%; }
      .docs-boot-main .docs-boot-line:nth-child(2) { width: 45%; }
      .docs-boot-main .docs-boot-line:nth-child(n+3) { height: 1rem; }
      .docs-boot-aside { opacity: .6; }
      @media (max-width: 900px) { .docs-boot-body { grid-template-columns: minmax(0,1fr); } .docs-boot-side, .docs-boot-aside { display: none; } }
      @media (prefers-reduced-motion: no-preference) { .docs-boot-line { animation: docs-boot-pulse 1.4s ease-in-out infinite; } @keyframes docs-boot-pulse { 0%,100% { opacity: 1 } 50% { opacity: .55 } } }
    </style>
  </head>
  <body>
    <docs-root>
      <div class="docs-boot-skeleton" role="status" aria-live="polite" aria-label="Loading documentation">
        <div class="docs-boot-bar">
          <span class="docs-boot-logo" aria-hidden="true">D</span>
          <span class="docs-boot-line" style="width: 9rem"></span>
          <span style="flex: 1"></span>
          <span class="docs-boot-line" style="width: 5rem"></span>
        </div>
        <div class="docs-boot-body">
          <div class="docs-boot-side">
            <span class="docs-boot-line" style="width: 70%"></span>
            <span class="docs-boot-line" style="width: 90%"></span>
            <span class="docs-boot-line" style="width: 80%"></span>
            <span class="docs-boot-line" style="width: 85%"></span>
            <span class="docs-boot-line" style="width: 60%"></span>
          </div>
          <div class="docs-boot-main">
            <span class="docs-boot-line"></span>
            <span class="docs-boot-line"></span>
            <span class="docs-boot-line"></span>
            <span class="docs-boot-line" style="width: 93%"></span>
            <span class="docs-boot-line" style="width: 88%"></span>
            <span class="docs-boot-line" style="width: 70%"></span>
          </div>
          <div class="docs-boot-aside">
            <span class="docs-boot-line" style="width: 80%"></span>
            <span class="docs-boot-line" style="width: 60%"></span>
            <span class="docs-boot-line" style="width: 70%"></span>
          </div>
        </div>
      </div>
    </docs-root>
  </body>
</html>
`;
    await this.write(path.join(srcDir, "index.html"), indexHtml);
    await this.write(path.join(srcDir, "styles.css"), this.stylesheet());
  }

  /**
   * @description Resolves the documented project's repository URL from its
   * `package.json`, normalizing git+ and git@github.com spellings and stripping
   * a trailing `.git`.
   * @param {DocsBuildContext} context - the active build context.
   * @returns {Promise<string | undefined>} the normalized URL, or `undefined`.
   */
  private async projectRepository(
    context: DocsBuildContext
  ): Promise<string | undefined> {
    try {
      const raw = await fs.readFile(
        path.join(context.projectRoot, "package.json"),
        "utf8"
      );
      const pkg = JSON.parse(raw) as {
        repository?: string | { url?: string };
        homepage?: string;
      };
      const value =
        typeof pkg.repository === "string"
          ? pkg.repository
          : pkg.repository?.url ?? pkg.homepage;
      if (!value) return undefined;
      return value
        .replace(/^git\+/, "")
        .replace(/^git@github\.com:/, "https://github.com/")
        .replace(/\.git$/, "");
    } catch {
      return undefined;
    }
  }

  private async writePreviewModules(
    context: DocsBuildContext,
    appSourceDir: string,
    previewDirectory: string
  ): Promise<void> {
    const snapshot = await this.readSnapshot(context);
    const components = snapshot.tables.components;
    const properties = snapshot.tables.componentProperties;
    const events = snapshot.tables.componentEvents;
    const previews = snapshot.tables.componentPreviews;
    const loaders = new Map<string, string>();
    const imports: string[] = [];

    for (const component of components) {
      const sourcePath = await this.componentSource(
        context,
        component.sourceFile
      );
      const componentSource = sourcePath
        ? await fs.readFile(sourcePath, "utf8")
        : undefined;
      const real =
        component.standalone !== false &&
        componentSource !== undefined &&
        /from\s+["']@angular\/core["']/.test(componentSource);
      let loader: string;
      if (real && component.exportName) {
        const relative = explicitRelative(appSourceDir, sourcePath as string);
        loader = `() => import(${JSON.stringify(relative)}).then((module) => module[${JSON.stringify(
          component.exportName
        )}])`;
      } else {
        const moduleName = `${pascal(component.name)}SyntheticPreview`;
        const fileName = `${safeName(component.name).toLowerCase() || "docs"}.preview.ts`;
        const componentProperties = properties.filter(
          (property) => property.componentUid === component.uid
        );
        const componentEvents = events.filter(
          (event) => event.componentUid === component.uid
        );
        await this.write(
          path.join(previewDirectory, fileName),
          this.syntheticPreview(
            moduleName,
            component.name,
            component.selector,
            componentProperties,
            componentEvents
          )
        );
        imports.push(
          `import { ${moduleName} } from "./previews/${fileName.replace(
            /\.ts$/,
            ""
          )}";`
        );
        loader = `() => Promise.resolve(${moduleName})`;
      }
      loaders.set(component.uid, loader);
      const componentPreviews = previews.filter(
        (preview) => preview.componentUid === component.uid
      );
      for (const preview of componentPreviews) {
        if (preview.kind === "storybook") continue;
        for (const key of [preview.entry, preview.uid]) {
          if (key) loaders.set(key, loader);
        }
      }
    }

    const lines = [
      ...imports,
      "",
      "export const DOCS_PREVIEWS: Record<string, () => Promise<unknown>> = {",
      ...[...loaders.entries()].map(
        ([key, loader]) => `  ${JSON.stringify(key)}: ${loader},`
      ),
      "};",
      "",
    ];
    await this.write(path.join(appSourceDir, "preview-registry.ts"), lines.join("\n"));
  }

  private async componentSource(
    context: DocsBuildContext,
    sourceFile: string | undefined
  ): Promise<string | undefined> {
    if (!sourceFile) return undefined;
    const candidates = [
      path.resolve(context.projectRoot, sourceFile),
      path.resolve(this.packageRoot, sourceFile),
    ].filter(
      (candidate) =>
        isInside(context.projectRoot, candidate) ||
        isInside(this.packageRoot, candidate)
    );
    for (const candidate of candidates) {
      if (existsSync(candidate)) return candidate;
    }
    const found = await this.searchForFile(context.projectRoot, sourceFile);
    if (!found) return undefined;
    return isInside(context.projectRoot, found) ? found : undefined;
  }

  private async searchForFile(
    root: string,
    sourceFile: string
  ): Promise<string | undefined> {
    const normalized = sourceFile.split(path.sep).join("/");
    const target = path.basename(normalized);
    const skip = new Set([
      "node_modules",
      ".git",
      "lib",
      "dist",
      "coverage",
      ".docaf-angular-app",
    ]);
    const visit = async (directory: string): Promise<string | undefined> => {
      let entries;
      try {
        entries = await fs.readdir(directory, { withFileTypes: true });
      } catch {
        return undefined;
      }
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (skip.has(entry.name)) continue;
          const found = await visit(path.join(directory, entry.name));
          if (found) return found;
        } else if (entry.name === target) {
          const candidate = path.join(directory, entry.name);
          if (candidate.split(path.sep).join("/").endsWith(normalized))
            return candidate;
        }
      }
      return undefined;
    };
    return visit(root);
  }

  private syntheticPreview(
    className: string,
    componentName: string,
    selector: string | undefined,
    properties: DocComponentPropertyRecord[],
    events: DocComponentEventRecord[]
  ): string {
    const invalidNames = [
      ...properties.map((property) => property.name),
      ...events.map((event) => event.name)
    ].filter((name) => !CODE_IDENTIFIER_PATTERN.test(name));
    if (invalidNames.length) {
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCS_PREVIEW_IDENTIFIER",
          message: `Synthetic preview generation refused non-identifier property or event names: ${invalidNames
            .map((name) => JSON.stringify(name))
            .join(
              ", "
            )}. Property and event names must match ^[_$A-Za-z][_$A-Za-z0-9]*$/.`
        }
      ]);
    }
    const lines = [
      `import { Component, EventEmitter, Input, Output } from "@angular/core";`,
      "",
      "@Component({",
      `  selector: ${JSON.stringify(selector ?? `docs-preview-${safeName(componentName).toLowerCase()}`)},`,
      "  standalone: true,",
      "  template: `",
      `    <div class="docs-synthetic-preview">`,
      `      <p class="docs-synthetic-title">${JSON.stringify(componentName)}</p>`,
      ...properties.map(
        (property) =>
          `      <p class="docs-synthetic-property"><span>${escapeHtml(
            property.name
          )}</span>: {{ ${property.name} }}</p>`
      ),
      ...events.map(
        (event) =>
          `      <button type="button" (click)="${event.name}.emit({})">Emit ${escapeHtml(
            event.name
          )}</button>`
      ),
      `      <p class="docs-synthetic-note">Synthetic Angular preview generated from the documented component contract.</p>`,
      `    </div>`,
      "  `,",
      "})",
      `export class ${className} {`,
      ...properties.map((property) =>
        property.alias
          ? `  @Input(${JSON.stringify(property.alias)}) ${property.name}: any;`
          : `  @Input() ${property.name}: any;`
      ),
      ...events.map(
        (event) => `  @Output() ${event.name} = new EventEmitter<any>();`
      ),
      "}",
      "",
    ];
    return lines.join("\n");
  }

  private resolveRequiredPackageRoot(
    requireFrom: NodeRequire,
    spec: string
  ): string | undefined {
    try {
      return path.dirname(
        realpathSync(requireFrom.resolve(`${spec}/package.json`))
      );
    } catch {
      // Fall back to resolving the package entry point.
    }
    try {
      let current = path.dirname(realpathSync(requireFrom.resolve(spec)));
      while (current !== path.dirname(current)) {
        if (existsSync(path.join(current, "package.json"))) return current;
        current = path.dirname(current);
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  private async stageLinkedForAngular(
    appDir: string,
    requireFromProject: NodeRequire,
    requireFromPackage: NodeRequire
  ): Promise<string | undefined> {
    const forAngularPackageJson = this.resolveDependency(
      requireFromProject,
      requireFromPackage,
      "@decaf-ts/for-angular"
    );
    const forAngularRoot = path.dirname(forAngularPackageJson);
    const consumerAngularRoot =
      this.resolveRequiredPackageRoot(requireFromProject, "@angular/core") ??
      this.resolveRequiredPackageRoot(requireFromPackage, "@angular/core");
    const forAngularRequire = createRequire(forAngularPackageJson);
    const forAngularAngularRoot = this.resolveRequiredPackageRoot(
      forAngularRequire,
      "@angular/core"
    );
    if (
      !consumerAngularRoot ||
      !forAngularAngularRoot ||
      consumerAngularRoot === forAngularAngularRoot
    ) {
      return undefined;
    }
    const fesmPath = path.join(
      forAngularRoot,
      "fesm2022",
      "decaf-ts-for-angular.mjs"
    );
    const typesPath = path.join(
      forAngularRoot,
      "types",
      "decaf-ts-for-angular.d.ts"
    );
    if (
      !existsSync(path.join(forAngularRoot, "package.json")) ||
      !existsSync(fesmPath) ||
      !existsSync(typesPath)
    ) {
      return undefined;
    }
    const stageRoot = path.join(appDir, ".docaf-deps");
    const stagedForAngular = path.join(stageRoot, "for-angular");
    await fs.rm(stageRoot, { recursive: true, force: true });
    await fs.mkdir(path.join(stagedForAngular, "fesm2022"), {
      recursive: true,
    });
    await fs.mkdir(path.join(stagedForAngular, "types"), {
      recursive: true,
    });
    await fs.copyFile(
      fesmPath,
      path.join(stagedForAngular, "fesm2022", "decaf-ts-for-angular.mjs")
    );
    await fs.copyFile(
      typesPath,
      path.join(stagedForAngular, "types", "decaf-ts-for-angular.d.ts")
    );
    const manifest = JSON.parse(
      await fs.readFile(forAngularPackageJson, "utf8")
    ) as {
      name?: string;
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
      [key: string]: unknown;
    };
    const stagedName = `@decaf-ts/docaf-staged-for-angular-${createHash("sha256")
      .update(appDir)
      .digest("hex")
      .slice(0, 12)}`;
    await fs.writeFile(
      path.join(stagedForAngular, "package.json"),
      `${JSON.stringify({ ...manifest, name: stagedName }, null, 2)}\n`,
      "utf8"
    );
    const dependencies = [
      ...new Set([
        ...Object.keys(manifest.dependencies ?? {}),
        ...Object.keys(manifest.peerDependencies ?? {}),
      ]),
    ];
    const stagedModules = path.join(stageRoot, "node_modules");
    await fs.mkdir(stagedModules, { recursive: true });
    for (const dependency of dependencies) {
      const fromConsumer =
        this.resolveRequiredPackageRoot(requireFromProject, dependency) ??
        this.resolveRequiredPackageRoot(requireFromPackage, dependency);
      if (fromConsumer) continue;
      const dependencyRoot = this.resolveRequiredPackageRoot(
        forAngularRequire,
        dependency
      );
      if (!dependencyRoot) continue;
      const linkPath = path.join(stagedModules, dependency);
      await fs.mkdir(path.dirname(linkPath), { recursive: true });
      try {
        await fs.symlink(dependencyRoot, linkPath, "dir");
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    return stagedForAngular;
  }

  private async ensureDependencies(appDir: string): Promise<void> {
    const localModules = path.join(appDir, "node_modules");
    if (existsSync(localModules)) return;
    try {
      createRequire(path.join(appDir, "package.json")).resolve(
        "@angular/core/package.json"
      );
      return;
    } catch {
      // Fall through to a workspace link.
    }
    const projectModules = path.join(this.packageRoot, "node_modules");
    if (!existsSync(projectModules)) return;
    try {
      await fs.symlink(projectModules, localModules, "dir");
    } catch {
      // Resolution may still succeed through a parent node_modules directory.
    }
  }

  private resolveDependency(
    requireFromProject: NodeRequire,
    requireFromPackage: NodeRequire,
    dependency: string
  ): string {
    try {
      return requireFromProject.resolve(`${dependency}/package.json`);
    } catch {
      return requireFromPackage.resolve(`${dependency}/package.json`);
    }
  }

  private resolveNgBinary(): string {
    const requireFromProject = createRequire(
      path.join(this.packageRoot, "package.json")
    );
    try {
      return requireFromProject.resolve("@angular/cli/bin/ng.js");
    } catch {
      const cliPackage = requireFromProject.resolve("@angular/cli/package.json");
      return path.join(path.dirname(cliPackage), "bin", "ng.js");
    }
  }

  private run(
    executable: string,
    args: string[],
    cwd: string,
    warnings: string[]
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [executable, ...args], {
        cwd,
        env: {
          ...process.env,
          CI: "1",
          NG_CLI_ANALYTICS: "false",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
      }, this.installTimeoutMs);
      child.stdout?.on("data", (chunk) => {
        stdout += String(chunk);
      });
      child.stderr?.on("data", (chunk) => {
        stderr += String(chunk);
      });
      child.on("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0) {
          if (/warning/i.test(stdout + stderr))
            warnings.push((stdout + stderr).trim().slice(-4000));
          resolve();
          return;
        }
        reject(
          new DocsBuildError([
            {
              severity: "error",
              code: "DOCS_ANGULAR_BUILD_FAILED",
              message: `Angular application build failed with exit code ${code}.\n${(
                stderr || stdout
              )
                .trim()
                .slice(-6000)}`,
            },
          ])
        );
      });
    });
  }

  private async bundleClassicScripts(distDir: string): Promise<void> {
    const entries = await fs.readdir(distDir);
    const polyfills = entries.find((entry) =>
      /^polyfills(?:-[^.]+)?\.js$/.test(entry)
    );
    const main = entries.find((entry) => /^main(?:-[^.]+)?\.js$/.test(entry));
    if (!main) {
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCS_ANGULAR_OUTPUT_MISSING",
          message: `Angular build finished without producing a main bundle in ${distDir}.`,
        },
      ]);
    }
    const entryFile = path.join(distDir, ".docaf-classic-entry.js");
    const bundleFile = path.join(distDir, ".docaf-main.bundle.js");
    await this.write(
      entryFile,
      `${[...(polyfills ? [polyfills] : []), main]
        .map((file) => `import "./${file}";`)
        .join("\n")}\n`
    );
    try {
      const esbuild = this.resolveEsbuild();
      await esbuild.build({
        entryPoints: [entryFile],
        bundle: true,
        format: "iife",
        platform: "browser",
        target: ["es2022"],
        outfile: bundleFile,
        allowOverwrite: true,
        ignoreAnnotations: true,
        minify: true,
        legalComments: "none",
        logLevel: "silent",
      });
    } catch (error) {
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCS_ANGULAR_BUNDLE_FAILED",
          message: `Failed to bundle the Angular application into a file:// compatible classic script: ${
            (error as Error).message
          }`,
        },
      ]);
    } finally {
      await fs.rm(entryFile, { force: true });
    }
    for (const entry of entries) {
      if (
        /^(?:chunk-.*|main(?:-[^.]+)?|polyfills(?:-[^.]+)?)\.js(?:\.map)?$/.test(
          entry
        )
      ) {
        await fs.rm(path.join(distDir, entry), { force: true });
      }
    }
    await fs.rename(bundleFile, path.join(distDir, "main.js"));
  }

  private async rewriteStaticIndex(
    context: DocsBuildContext,
    distDir: string
  ): Promise<void> {
    const indexPath = path.join(distDir, "index.html");
    const baseHref = context.config.output?.baseHref ?? "./";
    let html = await fs.readFile(indexPath, "utf8");
    html = html.replace(/<link rel="modulepreload"[^>]*>\s*/g, "");
    html = html.replace(
      /<script src="(?:main|polyfills)(?:-[^"]*)?\.js" type="module"><\/script>\s*/g,
      ""
    );
    html = html.replace(
      /<base href="[^"]*"\s*\/?>/i,
      `<base href="${escapeHtml(baseHref)}">`
    );
    await this.write(
      path.join(distDir, "file-protocol-shim.js"),
      this.fileProtocolShim()
    );
    if (!html.includes('src="main.js"')) {
      const bootstrap = [
        `<script>globalThis.__DOCAF_ASSETS_BASE__ = ${JSON.stringify(baseHref)};</script>`,
        '<script src="assets/docs/navigation.js"></script>',
        '<script src="assets/docs/pages.js"></script>',
        '<script src="assets/docs/search.js"></script>',
        '<script src="assets/i18n/en.js"></script>',
        '<script src="file-protocol-shim.js"></script>',
        '<script src="main.js"></script>',
      ].join("\n    ");
      html = html.replace(/\s*<\/body>/i, `\n    ${bootstrap}\n  </body>`);
    }
    const styles = this.customization?.css ?? [];
    if (styles.length) {
      const links = styles
        .map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`)
        .join("\n    ");
      html = html.replace(/\s*<\/head>/i, `\n    ${links}\n  </head>`);
    }
    await this.write(indexPath, html);
  }

  /**
   * @description Emits a real, prebuilt HTML document for every generated page.
   * @summary Resolves each page through {@link DocsPageService} against a
   * build-time in-memory database and renders the full page (title,
   * breadcrumbs, sections, member tables, examples, mermaid source, related
   * links and the deterministic preview host) into `<route>/index.html`. The
   * home page is injected into the root `index.html` as a hidden-skeleton
   * fragment so the shipped root document also carries real content before
   * hydration. Per-page documents load the same classic scripts, so the
   * Angular runtime enhances them when JavaScript is available while the
   * content remains readable without it.
   * @param {DocsBuildContext} context - the active build context.
   * @param {string} distDir - the built browser output directory.
   * @returns {Promise<void>} resolves when every static page is written.
   */
  private async emitStaticPages(
    context: DocsBuildContext,
    distDir: string
  ): Promise<void> {
    const snapshot = this.snapshot;
    if (!snapshot) return;
    const database = new DocsDatabase();
    await database.initialize();
    await hydrateDocsDatabase(database, snapshot);
    const service = new DocsPageService(database);
    const entries = await fs.readdir(distDir);
    const styles = entries.filter((entry) => /^styles.*\.css$/.test(entry));
    const customization = this.customization ?? { navLinks: [], css: [] };
    const siteTitle =
      customization.title ||
      snapshot.project.name ||
      context.config.project?.name ||
      "Documentation";
    const repositoryUrl = await this.projectRepository(context);
    const storybookOrigins = this.storybookOrigins(context.config);
    const runtimeConfig = {
      logo: customization.logo ?? null,
      title: siteTitle,
      navLinks: customization.navLinks ?? [],
      ...(customization.slogan ? { slogan: customization.slogan } : {}),
      ...(storybookOrigins.length ? { storybookOrigins } : {}),
      version: snapshot.project.version,
      buildId: snapshot.build.id,
      sourceRevision: snapshot.build.sourceRevision,
      ...(repositoryUrl ? { repositoryUrl } : {}),
    };
    const assetsFor = (route: string): StaticPageAssets => {
      const prefix = prefixForRoute(route);
      return {
      prefix,
      styles,
      favicon: "favicon.png",
      i18nScript: "assets/i18n/en.js",
      shimScript: "file-protocol-shim.js",
      mainScript: "main.js",
      pagesScript: "assets/docs/pages.js",
      searchScript: "assets/docs/search.js",
      navigationScript: "assets/docs/navigation.js",
      title: siteTitle,
      logo: customization.logo,
      navLinks: customization.navLinks ?? [],
      version: snapshot.project.version,
      slogan: customization.slogan,
      buildId: snapshot.build.id,
      sourceRevision: snapshot.build.sourceRevision,
      repositoryUrl,
      trackingCode: customization.trackingCode,
      config: {
        ...runtimeConfig,
        logo: customization.logo ? `${prefix}${customization.logo}` : null,
      },
      };
    };
    const navigationUidByRoute = new Map<string, string>();
    for (const page of snapshot.tables.pages)
      navigationUidByRoute.set(
        canonicalDocsRoute(page.route),
        page.navigationUid ?? "navigation:main"
      );
    const navigations: Record<string, DocsNavigationPayload> = {};
    const { pages, home, payloads } = await renderStaticSite(
      service,
      snapshot,
      assetsFor,
      customization.css ?? [],
      (route, layout) => {
        const navigationUid =
          navigationUidByRoute.get(canonicalDocsRoute(route)) ??
          "navigation:main";
        if (!navigations[navigationUid])
          navigations[navigationUid] = serializeDocsNavigation(layout);
        return serializeDocsLayout(layout, {
          route,
          prefix: prefixForRoute(route),
          stripSearch: true,
          stripNavigation: true,
          navigationUid,
          buildId: snapshot.build.id,
        });
      }
    );
    await this.writeLayoutPayloads(distDir, payloads);
    await this.write(
      path.join(distDir, docsNavigationPayloadFile()),
      navigationPayloadScript(navigations)
    );
    await writeStaticPages(
      distDir,
      pages.filter((page) => page.route !== "/")
    );
    if (home) {
      const indexPath = path.join(distDir, "index.html");
      if (existsSync(indexPath)) {
        let html = await fs.readFile(indexPath, "utf8");
        if (/<docs-root[^>]*>[\s\S]*?<\/docs-root>/i.test(html)) {
          html = html.replace(
            /<docs-root[^>]*>[\s\S]*?<\/docs-root>/i,
            `<docs-root><div class="docs-boot-skeleton" hidden></div>${home}</docs-root>`
          );
          await this.write(indexPath, html);
        }
      }
    }
  }

  private fileProtocolShim(): string {
    return `(function () {
  if (location.protocol !== "file:") return;
  function applyHash(url) {
    var value = String(url == null ? "" : url);
    var index = value.indexOf("#");
    if (index < 0) return;
    var hash = value.slice(index);
    if (location.hash === hash) return;
    location.hash = hash;
  }
  var pushState = history.pushState;
  var replaceState = history.replaceState;
  history.pushState = function (state, title, url) {
    if (url === undefined) return pushState.call(history, state, title);
    try {
      return pushState.call(history, state, title, url);
    } catch (error) {
      applyHash(url);
    }
  };
  history.replaceState = function (state, title, url) {
    if (url === undefined) return replaceState.call(history, state, title);
    try {
      return replaceState.call(history, state, title, url);
    } catch (error) {
      applyHash(url);
    }
  };
})();
`;
  }

  private resolveEsbuild(): {
    build(options: Record<string, unknown>): Promise<unknown>;
  } {
    const requireFromPackage = createRequire(
      path.join(this.packageRoot, "package.json")
    );
    try {
      const angularBuild = requireFromPackage.resolve(
        "@angular/build/package.json"
      );
      return createRequire(angularBuild)("esbuild");
    } catch {
      return requireFromPackage("esbuild");
    }
  }

  private async writeDataScript(
    file: string,
    globalName: string,
    value: unknown
  ): Promise<void> {
    await this.write(
      file,
      `globalThis.${globalName} = JSON.parse(${JSON.stringify(
        JSON.stringify(value ?? null)
      )});\n`
    );
  }

  /**
   * @description Emits the compact page-index and search payloads.
   * @summary Writes `assets/docs/pages.js` (page links + metadata only) and
   * `assets/docs/search.js` (the separate search index) for the static site and
   * the bulk-hydrating runtime. Neither payload contains the full doclet/table
   * snapshot.
   * @param {string} appDir - Root of the scaffolded Angular application.
   * @returns {Promise<void>} resolves when both payloads are written.
   */
  private async writePageIndexData(appDir: string): Promise<void> {
    const snapshot = this.snapshot;
    if (!snapshot) return;
    const docsAssets = path.join(appDir, "public", "assets", "docs");
    await this.writeDataScript(
      path.join(docsAssets, "pages.js"),
      "__DOCAF_PAGES_INDEX__",
      buildPageIndex(snapshot)
    );
    await this.writeDataScript(
      path.join(docsAssets, "search.js"),
      "__DOCAF_SEARCH_INDEX__",
      buildSearchIndex(snapshot)
    );
  }

  /**
   * @description Writes the compact per-route layout payload scripts.
   * @summary Emits one `assets/docs/layouts/<key>.js` classic data script per
   * non-empty payload so the runtime can resolve a route's layout with a script
   * tag instead of a network fetch.
   * @param {string} distDir - the built browser output directory.
   * @param {Array<{ route: string; payload: unknown }>} payloads - per-route payloads.
   * @returns {Promise<void>} resolves when every payload script is written.
   */
  private async writeLayoutPayloads(
    distDir: string,
    payloads: Array<{ route: string; payload: unknown }>
  ): Promise<void> {
    for (const { route, payload } of payloads) {
      if (!payload) continue;
      const file = path.join(distDir, docsLayoutPayloadFile(route));
      await this.write(
        file,
        layoutPayloadScript(payload as Parameters<typeof layoutPayloadScript>[0])
      );
    }
  }

  private async copyDist(
    distDir: string,
    outputDirectory: string
  ): Promise<string[]> {
    if (!existsSync(distDir)) {
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCS_ANGULAR_OUTPUT_MISSING",
          message: `Angular build finished without producing ${distDir}.`,
        },
      ]);
    }
    await fs.mkdir(outputDirectory, { recursive: true });
    const storybookTopLevel = this.storybookCatalogTopLevel;
    for (const entry of await fs.readdir(outputDirectory)) {
      if (
        entry === APP_DIRECTORY ||
        entry === "storybook" ||
        entry === storybookTopLevel
      )
        continue;
      await fs.rm(path.join(outputDirectory, entry), {
        recursive: true,
        force: true,
      });
    }
    const files: string[] = [];
    const walk = async (directory: string, prefix: string): Promise<void> => {
      for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
        const source = path.join(directory, entry.name);
        const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
        const destination = path.join(outputDirectory, relative);
        if (entry.isDirectory()) {
          await fs.mkdir(destination, { recursive: true });
          await walk(source, relative);
        } else {
          await fs.mkdir(path.dirname(destination), { recursive: true });
          await fs.copyFile(source, destination);
          files.push(relative);
        }
      }
    };
    await walk(distDir, "");
    return files.sort();
  }

  private async write(file: string, content: string): Promise<void> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, content, "utf8");
  }

  private async writeJson(file: string, value: unknown): Promise<void> {
    await this.write(file, `${JSON.stringify(value, null, 2)}\n`);
  }

  private stylesheet(): string {
    return `@import "@ionic/angular/css/core.css";
@import "@ionic/angular/css/normalize.css";
@import "@ionic/angular/css/structure.css";
@import "@ionic/angular/css/typography.css";
@import "@ionic/angular/css/display.css";

:root {
  color-scheme: light dark;
  --docs-border: #d7dbe0;
  --docs-muted: #5f6b7a;
  --docs-accent: #1f5fbf;
  --docs-surface: #f7f8fa;
  font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
}

html,
body {
  position: static;
  overflow: visible;
  height: auto;
}

body {
  margin: 0;
  line-height: 1.55;
  color: var(--docs-text, #16202b);
  background: var(--docs-bg, #ffffff);
}

a {
  color: var(--docs-accent);
}

docs-root,
docs-page-host,
.dcf-layout-container {
  display: block;
  width: 100%;
}

.dcf-layout-row {
  display: flex;
  flex-wrap: wrap;
  width: 100%;
  gap: 1.5rem;
}

.dcf-grid {
  display: grid;
  gap: 1.5rem;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.dcf-grid-col {
  min-width: 0;
}

.dcf-layout-row:has(.docs-nav):has(.docs-toc) {
  grid-template-columns: minmax(10rem, 14rem) minmax(0, 1fr) minmax(10rem, 14rem);
  align-items: start;
  padding: 0 1.5rem;
}

.dcf-layout-row:has(.docs-nav):not(:has(.docs-toc)) {
  grid-template-columns: minmax(10rem, 14rem) minmax(0, 1fr);
  align-items: start;
  padding: 0 1.5rem;
}

.dcf-layout-row:has(.docs-nav):not(:has(.docs-toc)) > .dcf-grid-col:nth-child(3) {
  display: none;
}

.dcf-layout-row:has(.docs-brand),
.dcf-layout-row.docs-footer {
  padding: 0.75rem 1.5rem;
}

@media (max-width: 900px) {
  .dcf-layout-row:has(.docs-nav),
  .dcf-layout-row:has(.docs-nav):has(.docs-toc) {
    grid-template-columns: minmax(0, 1fr);
    padding: 0 1rem;
  }

  .dcf-layout-row:has(.docs-nav) > .dcf-grid-col {
    grid-column: 1 / -1;
  }
}

.dcf-grid-col[class*="dcf-child-1-1"] {
  grid-column: 1 / -1;
}

.dcf-grid-col[class*="dcf-child-1-2"] {
  grid-column: span 1;
}

.dcf-grid-col[class*="dcf-child-2-2"] {
  grid-column: span 1;
}

.dcf-grid-col[class*="dcf-child-1-3"] {
  grid-column: span 1;
}

.dcf-grid-col[class*="dcf-child-2-3"] {
  grid-column: span 1;
}

.dcf-grid-col[class*="dcf-child-3-3"] {
  grid-column: span 1;
}

.dcf-width-1-1 {
  width: 100%;
}

.docs-brand {
  font-weight: 700;
  font-size: 1.15rem;
  text-decoration: none;
}

.docs-heading {
  margin: 0.4em 0;
  line-height: 1.2;
}

.docs-nav,
.docs-toc,
.docs-related,
.docs-member-list,
.docs-search-results,
.docs-examples {
  list-style: none;
  margin: 0;
  padding: 0;
}

.docs-nav-nested {
  padding-inline-start: 1rem;
}

.docs-nav-item,
.docs-related li {
  margin: 0.25rem 0;
}

.docs-nav-group {
  font-weight: 600;
  color: var(--docs-muted);
}

.docs-toc a,
.docs-breadcrumbs a {
  text-decoration: none;
}

.docs-breadcrumb-separator {
  margin: 0 0.4rem;
  color: var(--docs-muted);
}

.docs-section {
  margin: 2rem 0;
}

.docs-code,
.docs-markdown {
  overflow: auto;
  padding: 0.85rem;
  border-radius: 6px;
  background: var(--docs-surface);
  border: 1px solid var(--docs-border);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 0.86rem;
  white-space: pre-wrap;
}

.docs-member {
  padding: 0.6rem 0;
  border-bottom: 1px solid var(--docs-border);
}

.docs-member-name {
  font-weight: 600;
}

.docs-member-signature {
  margin-inline-start: 0.4rem;
  color: var(--docs-muted);
}

.docs-member-kind,
.docs-search-kind,
.docs-preview-framework {
  margin-inline-start: 0.4rem;
  color: var(--docs-muted);
  font-size: 0.82rem;
  text-transform: uppercase;
}

.docs-member-description,
.docs-search-summary {
  margin: 0.3rem 0 0;
  color: var(--docs-muted);
}

.docs-search {
  margin: 0 0 1rem;
}

.docs-search-input {
  width: 100%;
  max-width: 32rem;
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--docs-border);
  border-radius: 6px;
}

.docs-search-results {
  margin-top: 0.5rem;
}

.docs-search-results li {
  margin: 0.3rem 0;
}

.docs-preview {
  border: 1px solid var(--docs-border);
  border-radius: 8px;
  padding: 1rem;
  margin: 1.5rem 0;
  background: var(--docs-surface);
}

.docs-preview-controls {
  display: grid;
  gap: 0.75rem;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  margin: 1rem 0;
}

.docs-preview-control {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  font-size: 0.9rem;
}

.docs-preview-control input[type="text"],
.docs-preview-control input[type="number"] {
  padding: 0.4rem 0.5rem;
  border: 1px solid var(--docs-border);
  border-radius: 4px;
}

.docs-preview-stage {
  background: var(--docs-preview-stage-bg);
  border: 1px dashed var(--docs-border);
  border-radius: 6px;
  padding: 1rem;
}

.docs-synthetic-preview {
  border: 1px solid var(--docs-border);
  border-radius: 6px;
  padding: 0.75rem;
  background: var(--docs-bg);
}

.docs-synthetic-title {
  font-weight: 700;
  margin: 0 0 0.5rem;
}

.docs-synthetic-property span {
  font-weight: 600;
  margin-inline-end: 0.35rem;
}

.docs-synthetic-note,
.docs-preview-fallback {
  color: var(--docs-muted);
  font-size: 0.85rem;
}

.docs-table {
  border-collapse: collapse;
  width: 100%;
}

.docs-table th,
.docs-table td {
  border: 1px solid var(--docs-border);
  padding: 0.4rem 0.55rem;
  text-align: start;
  vertical-align: top;
}

.docs-page-error,
.docs-page-loading {
  max-width: 60rem;
  margin: 2rem auto;
  padding: 0 1.5rem;
}

@media (max-width: 900px) {
  .dcf-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .dcf-grid-col[class*="dcf-child-"] {
    grid-column: 1 / -1;
  }
}

/* ------------------------------------------------------------------------
 * Minimalist design system (FE-1). Extends the legacy --docs-* tokens with a
 * light/dark palette, a type scale, a spacing scale, radii, and one focus
 * ring. Everything below is additive; the earlier rules stay as a fallback so
 * existing markup keeps rendering even if a token is unavailable.
 * --------------------------------------------------------------------- */
:root {
  color-scheme: light dark;
  --docs-bg: #ffffff;
  --docs-bg-elevated: rgba(255, 255, 255, 0.86);
  --docs-surface: #f6f7f9;
  --docs-surface-strong: #eef1f5;
  --docs-border: #e3e6eb;
  --docs-border-strong: #cbd2db;
  --docs-text: #1b232d;
  --docs-text-strong: #0c1219;
  --docs-muted: #5c6775;
  --docs-accent: #1f5fbf;
  --docs-accent-contrast: #ffffff;
  --docs-accent-soft: #e9f0ff;
  --docs-danger: #b42318;
  --docs-code-bg: #0f1722;
  --docs-code-toolbar: #172131;
  --docs-code-toolbar-text: #b9c6d6;
  --docs-code-text: #dbe6f3;
  --docs-code-border: #26344a;
  --docs-code-control-border: #33465e;
  --docs-code-control-text: #d7e4f5;
  --docs-code-control-border-hover: #6f8fb5;
  --docs-code-gutter-text: #5d6f86;
  --docs-code-gutter-border: #26344a;
  --docs-code-gutter-bg: #0c131d;
  --docs-code-keyword: #7db1ff;
  --docs-code-string: #9ee6a8;
  --docs-code-number: #f2c07b;
  --docs-code-comment: #7c8ea4;
  --docs-code-type: #e6b7ff;
  --docs-code-function: #ffd479;
  --docs-preview-stage-bg: #ffffff;
  --docs-radius-sm: 4px;
  --docs-radius: 6px;
  --docs-radius-lg: 10px;
  --docs-space-1: 0.25rem;
  --docs-space-2: 0.5rem;
  --docs-space-3: 0.75rem;
  --docs-space-4: 1rem;
  --docs-space-5: 1.5rem;
  --docs-space-6: 2rem;
  --docs-space-7: 3rem;
  --docs-font-body: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  --docs-font-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  --docs-text-xs: 0.75rem;
  --docs-text-sm: 0.8125rem;
  --docs-text-md: 0.9375rem;
  --docs-text-lg: 1.125rem;
  --docs-text-xl: 1.5rem;
  --docs-text-2xl: 2rem;
  --docs-header-height: 3.5rem;
  --docs-content-max: 72ch;
  --docs-motion: 120ms ease;
  --docs-focus-ring: 0 0 0 2px var(--docs-bg), 0 0 0 4px var(--docs-accent);
  --docs-shadow: none;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --docs-bg: #0e1217;
    --docs-bg-elevated: rgba(14, 18, 23, 0.88);
    --docs-surface: #161c24;
    --docs-surface-strong: #1d242e;
    --docs-border: #27303b;
    --docs-border-strong: #3a4655;
    --docs-text: #d7dde5;
    --docs-text-strong: #f2f5f8;
    --docs-muted: #98a3b1;
    --docs-accent: #7aa2f7;
    --docs-accent-contrast: #0b1017;
    --docs-accent-soft: #182538;
    --docs-danger: #ff8f84;
  }
}

:root[data-theme="dark"] {
  color-scheme: dark;
  --docs-bg: #0e1217;
  --docs-bg-elevated: rgba(14, 18, 23, 0.88);
  --docs-surface: #161c24;
  --docs-surface-strong: #1d242e;
  --docs-border: #27303b;
  --docs-border-strong: #3a4655;
  --docs-text: #d7dde5;
  --docs-text-strong: #f2f5f8;
  --docs-muted: #98a3b1;
  --docs-accent: #7aa2f7;
  --docs-accent-contrast: #0b1017;
  --docs-accent-soft: #182538;
  --docs-danger: #ff8f84;
}

:root[data-theme="light"] {
  color-scheme: light;
}

/* Tier 1: primitives. Stable, theme-agnostic values. */
:root {
  --docaf-color-blue-600: #1f5fbf;
  --docaf-color-blue-400: #7aa2f7;
  --docaf-color-slate-950: #0e1217;
  --docaf-color-slate-50: #f6f7f9;
  --docaf-color-amber-100: #fff3d6;
  --docaf-color-amber-700: #8a5a00;
  --docaf-color-black: #000000;
  --docaf-color-white: #ffffff;
  --docaf-space-1: 0.25rem;
  --docaf-space-2: 0.5rem;
  --docaf-space-4: 1rem;
  --docaf-space-6: 2rem;
  --docaf-radius-1: 4px;
  --docaf-radius-2: 6px;
  --docaf-radius-3: 10px;
}
/* Tier 2 + 3: semantic/component tokens supplied by each shipped theme. */
:root[data-theme="solar"] {
  color-scheme: light;
  --docs-bg: #fffaf1;
  --docs-bg-elevated: rgba(255, 250, 241, 0.9);
  --docs-surface: #fdf1dc;
  --docs-surface-strong: #f8e6c6;
  --docs-border: #e7d4b4;
  --docs-border-strong: #cfae79;
  --docs-text: #3a2c1a;
  --docs-text-strong: #221506;
  --docs-muted: #7b6647;
  --docs-accent: #a25400;
  --docs-accent-contrast: #ffffff;
  --docs-accent-soft: #ffe6bf;
  --docs-danger: #a3241b;
}
:root[data-theme="contrast"] {
  color-scheme: dark;
  --docs-bg: #000000;
  --docs-bg-elevated: #000000;
  --docs-surface: #0a0a0a;
  --docs-surface-strong: #161616;
  --docs-border: #ffffff;
  --docs-border-strong: #ffffff;
  --docs-text: #ffffff;
  --docs-text-strong: #ffffff;
  --docs-muted: #e6e6e6;
  --docs-accent: #ffe14d;
  --docs-accent-contrast: #000000;
  --docs-accent-soft: #2a2400;
  --docs-danger: #ff6b6b;
}

html {
  -webkit-text-size-adjust: 100%;
  scroll-behavior: smooth;
}

body {
  margin: 0;
  font-family: var(--docs-font-body);
  font-size: 1rem;
  line-height: 1.6;
  color: var(--docs-text);
  background: var(--docs-bg);
}

a {
  color: var(--docs-accent);
  text-underline-offset: 2px;
}

a:hover {
  text-decoration-thickness: 2px;
}

code,
pre,
kbd,
samp {
  font-family: var(--docs-font-mono);
}

:focus-visible {
  outline: none;
  box-shadow: var(--docs-focus-ring);
  border-radius: var(--docs-radius-sm);
}

.docs-skip-link {
  position: fixed;
  left: -999px;
  top: 0;
  z-index: 200;
  padding: 0.55rem 0.85rem;
  border-radius: 0 var(--docs-radius) var(--docs-radius) 0;
  background: var(--docs-bg);
  color: var(--docs-text-strong);
  border: 1px solid var(--docs-border);
}

.docs-skip-link:focus {
  left: 0;
  top: 0;
}

.docs-site-header {
  position: sticky;
  top: 0;
  z-index: 50;
  background: var(--docs-bg-elevated);
  backdrop-filter: blur(10px) saturate(1.4);
  border-bottom: 1px solid var(--docs-border);
}

.docs-site-header-inner {
  min-height: var(--docs-header-height);
  padding: 0.35rem 1.5rem;
}

.docs-site-footer {
  border-top: 1px solid var(--docs-border);
  color: var(--docs-muted);
  background: var(--docs-surface);
}

.docs-body-layout {
  padding-top: 1.75rem;
}

.docs-body-main {
  max-width: var(--docs-content-max);
}

.docs-prose,
.docs-tutorial {
  color: var(--docs-text);
}

.docs-section-title,
.docs-member-group-title,
.docs-parameters-title,
.docs-returns-title,
.docs-related-title,
.docs-source-title {
  color: var(--docs-text-strong);
}

.docs-prose code,
.docs-tutorial code {
  background: var(--docs-surface);
  border: 1px solid var(--docs-border);
  border-radius: var(--docs-radius-sm);
}

.docs-table {
  border-collapse: collapse;
  width: 100%;
  font-size: var(--docs-text-sm);
}

.docs-table thead th {
  position: sticky;
  top: 0;
  background: var(--docs-surface);
  color: var(--docs-muted);
  font-size: var(--docs-text-xs);
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  border-bottom: 1px solid var(--docs-border-strong);
}

.docs-table th,
.docs-table td {
  border: 0;
  border-bottom: 1px solid var(--docs-border);
  padding: 0.5rem 0.65rem;
  text-align: start;
  vertical-align: top;
}

.docs-table tbody tr:last-child td {
  border-bottom: 0;
}

.docs-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--docs-border);
  border-radius: var(--docs-radius);
}

.docs-heading {
  color: var(--docs-text-strong);
  scroll-margin-top: calc(var(--docs-header-height) + 0.75rem);
}

.docs-mermaid {
  margin: 1.25rem 0;
  padding: 1rem;
  overflow-x: auto;
  text-align: center;
  background: var(--docs-bg);
  border: 1px solid var(--docs-border);
  border-radius: var(--docs-radius);
}

.docs-mermaid svg {
  max-width: 100%;
  height: auto;
}

pre.docs-mermaid {
  margin: 1.25rem 0;
}

pre.docs-mermaid code {
  white-space: pre;
}

pre.docs-mermaid[data-mermaid-state="error"] {
  border-color: var(--docs-danger);
}

.docs-mermaid-error-message {
  color: var(--docs-danger);
  font-size: var(--docs-text-sm);
}

.docs-search-input,
.docs-preview-control input[type="text"],
.docs-preview-control input[type="number"] {
  background: var(--docs-bg);
  color: var(--docs-text);
  border: 1px solid var(--docs-border-strong);
  border-radius: var(--docs-radius);
}

.docs-search-input::placeholder {
  color: var(--docs-muted);
}

.docs-badge {
  background: var(--docs-accent-soft);
  color: var(--docs-accent);
}

.docs-prose a,
.docs-tutorial a,
.docs-member-description a,
.docs-search-summary a {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.docs-page-error {
  color: var(--docs-danger);
}

@media (max-width: 1000px) {
  .docs-site-header-inner {
    padding: 0.35rem 1rem;
  }
  .docs-body-layout,
  .docs-body-no-toc {
    padding-left: 1rem;
    padding-right: 1rem;
  }
}

.docs-symbol-title,
.docs-home-title,
.docs-heading {
  overflow-wrap: break-word;
  word-break: normal;
}

.docs-table-wrap {
  position: relative;
  overflow-x: auto;
  border: 1px solid var(--docs-border);
  border-radius: var(--docs-radius);
  background:
    linear-gradient(to right, var(--docs-bg) 30%, rgba(0, 0, 0, 0)) left center / 2.5rem 100% no-repeat,
    linear-gradient(to left, var(--docs-bg) 30%, rgba(0, 0, 0, 0)) right center / 2.5rem 100% no-repeat;
  background-attachment: local, local;
  scrollbar-width: thin;
}
.docs-table-wrap::after {
  content: "Swipe to see more →";
  display: block;
  padding: 0.35rem 0.6rem 0;
  color: var(--docs-muted);
  font-size: var(--docs-text-xs);
}
@media (min-width: 901px) {
  .docs-table-wrap::after {
    content: none;
  }
}

.docs-mermaid {
  overflow-x: auto;
  overflow-y: hidden;
}
.docs-mermaid-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-bottom: 0.5rem;
  color: var(--docs-muted);
  font-size: var(--docs-text-xs);
}
.docs-mermaid-label {
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.docs-mermaid-fullscreen {
  padding: 0.2rem 0.55rem;
  border: 1px solid var(--docs-border-strong);
  border-radius: var(--docs-radius);
  background: var(--docs-bg);
  color: var(--docs-text);
  font: inherit;
  font-size: var(--docs-text-xs);
  cursor: pointer;
}
.docs-mermaid-text {
  margin-top: 0.5rem;
  text-align: start;
  color: var(--docs-muted);
  font-size: var(--docs-text-sm);
}
.docs-mermaid-text summary {
  cursor: pointer;
}
.docs-mermaid-text pre {
  overflow-x: auto;
  padding: 0.6rem;
  background: var(--docs-surface);
  border-radius: var(--docs-radius);
}
.docs-mermaid:fullscreen {
  background: var(--docs-bg);
  padding: 1.5rem;
  overflow: auto;
}
.docs-mermaid:fullscreen svg {
  max-width: none;
  min-width: min(100%, 60rem);
}

@media (max-width: 640px) {
  .docs-page h1,
  .docs-home-title {
    font-size: clamp(1.75rem, 7vw, 2rem);
  }
  .docs-mermaid svg {
    min-width: 680px;
    max-width: none;
    height: auto;
  }
  .docs-mermaid {
    padding: 0.75rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  html {
    scroll-behavior: auto;
  }
  *,
  *::before,
  *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}
`;
  }
}
