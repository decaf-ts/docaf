import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { DocsBuildError } from "../../generator/diagnostics";
import type { DocsBuildContext } from "../DocsBuildTarget";
import type { DocsBuildResult } from "../DocsBuildTarget";
import type { StaticPageAssets } from "../StaticSiteRenderer";
import type { DocsNavigationPayload } from "../../runtime/layout-payload";
import type { AngularBuildHost } from "./angular-build-host";
import { APP_DIRECTORY, escapeHtml } from "./angular-build-utils";
import { writeLayoutPayloads } from "./angular-build-io";
import { storybookOrigins } from "./angular-storybook";
import { projectRepository } from "./angular-write-stage";

/**
 * @description Runs the build phase of the Angular docs target against a prepared scaffold.
 * @summary Spawns `ng build` inside the throwaway app, rebundles the Angular chunks into a
 * classic script for `file://` compatibility, rewrites the static index and emits prebuilt
 * static pages, then copies the browser output into the configured output directory while
 * returning timing and warning metadata.
 * @class AngularBuildStage
 * @param {AngularBuildHost} host - Shared host state providing configuration, writes, process
 * execution, and toolchain resolution.
 */
export class AngularBuildStage {
  /**
   * @description Creates the stage bound to the shared Angular build host.
   * @param {AngularBuildHost} host - Shared host state used for all stage operations.
   */
  constructor(private readonly host: AngularBuildHost) {}

  /**
   * @description Builds the scaffolded Angular application and publishes the browser output.
   * @summary Spawns the resolved `ng build` with the configured build configuration inside the
   * scaffold, then applies the file-protocol-safe post-processing: rebundles the runtime chunks
   * as classic (non-module) scripts, converts the snapshot/i18n payloads into plain data
   * scripts, injects the history-shim needed for hash routing under `file://`, and rewrites the
   * static `index.html` (relative base href, classic script tags, no module preload hints).
   * Finally the produced `dist/browser` output is copied into `context.outputDirectory`, and
   * the collected warnings are returned with the result. Static pages are emitted before the
   * copy so the published output includes their prebuilt HTML.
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
    const ngBin = this.host.resolveNgBinary();
    const warnings: string[] = [];
    await this.host.run(
      ngBin,
      ["build", "--configuration", this.host.configuration],
      appDir,
      warnings
    );

    await this.bundleClassicScripts(distDir);
    await this.rewriteStaticIndex(context, distDir);
    await this.emitStaticPages(context, distDir);

    const files = await this.copyDist(distDir, context.outputDirectory);
    return {
      targetId: "angular",
      rendererFlavour: "angular",
      outputDirectory: context.outputDirectory,
      files,
      durationMs: Date.now() - started,
      warnings,
    };
  }

  /**
   * @description Rebundles the Angular build output into a single classic `main.js` script.
   * @summary Locates the emitted polyfills and main bundles, writes a temporary entry module
   * importing both, bundles it as an IIFE with esbuild (`format: "iife"`, `platform: "browser"`,
   * `target: "es2022"`, minified, no legal comments) so it can run without module support under
   * `file://`, removes the original chunks/maps, and renames the result to `main.js`.
   * @param {string} distDir - The Angular browser output directory.
   * @returns {Promise<void>} Resolves when `main.js` has been produced.
   * @throws {DocsBuildError} When no main bundle was emitted (`DOCS_ANGULAR_OUTPUT_MISSING`) or
   * esbuild fails (`DOCS_ANGULAR_BUNDLE_FAILED`).
   */
  async bundleClassicScripts(distDir: string): Promise<void> {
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
    await this.host.write(
      entryFile,
      `${[...(polyfills ? [polyfills] : []), main]
        .map((file) => `import "./${file}";`)
        .join("\n")}\n`
    );
    try {
      const esbuild = this.host.resolveEsbuild();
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

  /**
   * @description Rewrites the built `index.html` for static, `file://`-safe loading.
   * @summary Removes modulepreload hints and the original module script tags, rewrites the base
   * href from the context output config, writes `file-protocol-shim.js` to patch history
   * navigation under `file://`, injects classic bootstrap scripts for the runtime config,
   * navigation/pages/search data scripts, i18n payload, shim, and `main.js`, and appends any
   * configured customization stylesheets to the document head.
   * @param {DocsBuildContext} context - The build context supplying the base href and config.
   * @param {string} distDir - The Angular browser output directory.
   * @returns {Promise<void>} Resolves when the index and shim have been written.
   */
  async rewriteStaticIndex(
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
    await this.host.write(
      path.join(distDir, "file-protocol-shim.js"),
      fileProtocolShim()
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
    const styles = this.host.customization?.css ?? [];
    if (styles.length) {
      const links = styles
        .map((href) => `<link rel="stylesheet" href="${escapeHtml(href)}">`)
        .join("\n    ");
      html = html.replace(/\s*<\/head>/i, `\n    ${links}\n  </head>`);
    }
    await this.host.write(indexPath, html);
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
   * content remains readable without it. Also writes the per-route layout
   * payload scripts and the shared navigation payload; returns without writing
   * when the host has no snapshot loaded.
   * @param {DocsBuildContext} context - the active build context.
   * @param {string} distDir - the built browser output directory.
   * @returns {Promise<void>} resolves when every static page is written.
   */
  async emitStaticPages(
    context: DocsBuildContext,
    distDir: string
  ): Promise<void> {
    const snapshot = this.host.snapshot;
    if (!snapshot) return;
    const [
      { DocsDatabase },
      { hydrateDocsDatabase },
      { DocsPageService },
      { renderStaticSite, writeStaticPages, prefixForRoute },
      {
        canonicalDocsRoute,
        docsNavigationPayloadFile,
        navigationPayloadScript,
        serializeDocsLayout,
        serializeDocsNavigation,
      },
    ] = await Promise.all([
      import("../../database/DocsDatabase"),
      import("../../snapshot/hydrate"),
      import("../../ui/DocsPageService"),
      import("../StaticSiteRenderer"),
      import("../../runtime/layout-payload"),
    ]);
    const database = new DocsDatabase();
    await database.initialize();
    await hydrateDocsDatabase(database, snapshot);
    const service = new DocsPageService(database);
    const entries = await fs.readdir(distDir);
    const styles = entries.filter((entry) => /^styles.*\.css$/.test(entry));
    const customization = this.host.customization ?? { navLinks: [], css: [] };
    const siteTitle =
      customization.title ||
      snapshot.project.name ||
      context.config.project?.name ||
      "Documentation";
    const repositoryUrl = await projectRepository(context);
    const origins = storybookOrigins(context.config);
    const runtimeConfig = {
      logo: customization.logo ?? null,
      title: siteTitle,
      navLinks: customization.navLinks ?? [],
      ...(customization.slogan ? { slogan: customization.slogan } : {}),
      ...(origins.length ? { storybookOrigins: origins } : {}),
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
    await writeLayoutPayloads(this.host, distDir, payloads);
    await this.host.write(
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
          await this.host.write(indexPath, html);
        }
      }
    }
  }

  /**
   * @description Copies the built browser output into the site output directory.
   * @summary Removes stale entries from the output directory while preserving the Angular app
   * scaffold, the literal `storybook` directory, and any recorded Storybook top-level catalog
   * directory, then recursively copies every file from `distDir` into `outputDirectory` and
   * returns the sorted list of copied relative paths.
   * @param {string} distDir - The Angular browser output directory to copy from.
   * @param {string} outputDirectory - The final site output directory.
   * @returns {Promise<string[]>} Sorted relative paths of the copied files.
   * @throws {DocsBuildError} When `distDir` does not exist (`DOCS_ANGULAR_OUTPUT_MISSING`).
   */
  async copyDist(distDir: string, outputDirectory: string): Promise<string[]> {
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
    const storybookTopLevel = this.host.storybookCatalogTopLevel;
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
      for (const entry of await fs.readdir(directory, {
        withFileTypes: true,
      })) {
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
}

/**
 * @description Returns the browser script that adapts history navigation for `file://` pages.
 * @summary Under the `file:` protocol, `history.pushState`/`replaceState` cannot change the
 * path, so the shim falls back to updating `location.hash` when those calls throw. Under other
 * protocols the shim returns immediately without changing behavior.
 * @returns {string} The IIFE source written to `file-protocol-shim.js`.
 * @function fileProtocolShim
 * @category Build
 * @memberOf module:docaf.build
 */
function fileProtocolShim(): string {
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
