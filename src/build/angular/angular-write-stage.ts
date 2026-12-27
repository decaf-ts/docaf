import fs from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { DocsBuildContext } from "../DocsBuildTarget";
import type { AngularBuildHost } from "./angular-build-host";
import { explicitRelative, isRenderablePlugin } from "./angular-build-utils";
import {
  APP_CONFIG_SOURCE,
  APP_ROUTES_SOURCE,
  EMPTY_PLUGIN_REGISTRY_SOURCE,
  MAIN_SOURCE,
  ROOT_COMPONENT_SOURCE,
  buildIndexHtml,
} from "./angular-app-templates";
import { ANGULAR_STYLESHEET } from "./angular-stylesheet";
import { storybookOrigins } from "./angular-storybook";
import {
  resolveDependency,
  stageLinkedForAngular,
} from "./angular-dependencies";

/**
 * @description Writes the generated Angular application sources into the scaffold.
 * @summary Emits `angular.json`, the tsconfig and package manifests, `main.ts`, the root
 * component, the application config, the router configuration, `index.html`, and the stylesheet.
 * The app config provides the generated `DOCS_ANGULAR_PLUGINS` object under the
 * `DOCS_ANGULAR_PLUGINS` injection token alongside the preview and runtime providers, and the
 * routes prepend one {@link PageContribution}-driven route per plugin page (resolving each
 * page's component from the generated component map) before the catch-all docs host route. The
 * plugin registry produced by {@link renderPluginRegistry} is written to
 * `plugin-registry.ts`, falling back to an empty registry when no plugins were staged. The
 * generated tsconfig maps the `@decaf-ts/docaf` subpaths (and `@angular/*`) to the installed
 * sources or build output, aliases `@decaf-ts/for-angular` to the staged copy when one was
 * produced, and includes TypeScript plugin entries through their real paths so Angular
 * AOT-compiles them with the app.
 * @param {AngularBuildHost} host - Shared host providing package root, customization, and plugin
 * state.
 * @param {DocsBuildContext} context - The build context (project metadata, output base href).
 * @param {string} appDir - Root of the scaffolded Angular app.
 * @param {string} srcDir - The app's `src` directory.
 * @param {string} appSourceDir - The app's `src/app` directory.
 * @returns {Promise<void>} Resolves when every scaffold source file has been written.
 * @function writeProjectFiles
 * @category Build
 * @memberOf module:docaf.build
 */
export async function writeProjectFiles(
  host: AngularBuildHost,
  context: DocsBuildContext,
  appDir: string,
  srcDir: string,
  appSourceDir: string
): Promise<void> {
  const snapshot = await host.readSnapshot(context);
  const projectName =
    snapshot.project.name || context.config.project?.name || "Documentation";
  const customization = host.customization ?? { navLinks: [], css: [] };
  const siteTitle = customization.title || projectName;
  const baseHref = context.config.output?.baseHref ?? "./";
  const sourceRoot = path.join(host.packageRoot, "src");
  const hasSource = existsSync(path.join(sourceRoot, "index.ts"));
  const libraryRoot = hasSource
    ? sourceRoot
    : path.join(host.packageRoot, "lib", "esm");
  const extension = hasSource ? ".ts" : ".js";
  const requireFromProject = createRequire(
    path.join(context.projectRoot, "package.json")
  );
  const requireFromPackage = createRequire(
    path.join(host.packageRoot, "package.json")
  );
  const angularScopeRoot = path.dirname(
    path.dirname(
      resolveDependency(requireFromProject, requireFromPackage, "@angular/core")
    )
  );
  const stagedForAngular = await stageLinkedForAngular(
    host,
    appDir,
    requireFromProject,
    requireFromPackage
  );
  const paths: Record<string, string[]> = {
    "@decaf-ts/docaf": [
      explicitRelative(appDir, path.join(libraryRoot, `index${extension}`)),
    ],
    "@decaf-ts/docaf/ui": [
      explicitRelative(
        appDir,
        path.join(libraryRoot, "ui", `index${extension}`)
      ),
    ],
    "@decaf-ts/docaf/for-angular": [
      explicitRelative(
        appDir,
        path.join(libraryRoot, "for-angular", `index${extension}`)
      ),
    ],
    "@angular/*": [explicitRelative(appDir, path.join(angularScopeRoot, "*"))],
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
  await host.writeJson(path.join(appDir, "angular.json"), angularJson);

  /**
   * Relative paths of plugin entries authored as TypeScript source, appended to the generated
   * `tsconfig.app.json` `include` so Angular AOT-compiles them alongside the app. Only `.ts` and
   * `.tsx` entries are collected; compiled JavaScript entries resolve through their registry
   * import specifier instead. Each entry is resolved through `realpath` before being made
   * relative to the generated app directory, so locally installed plugins reached through a
   * symlink (for example via `npm link` or a workspace) contribute their real source location,
   * ensuring Angular compiles the same file the host loaded.
   */
  const pluginTypeScriptIncludes = (host.pluginHost?.plugins ?? [])
    .filter((plugin) => isRenderablePlugin(plugin, host.pluginHost?.catalog))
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
  await host.writeJson(path.join(appDir, "tsconfig.app.json"), tsconfig);

  const packageJson = {
    name: "decaf-docs-angular-app",
    version: "0.0.0",
    private: true,
    type: "module",
    scripts: {
      build: "ng build",
    },
  };
  await host.writeJson(path.join(appDir, "package.json"), packageJson);

  await host.write(path.join(srcDir, "main.ts"), MAIN_SOURCE);
  await host.write(
    path.join(appSourceDir, "docs-root.component.ts"),
    ROOT_COMPONENT_SOURCE
  );
  await host.write(path.join(appSourceDir, "app.config.ts"), APP_CONFIG_SOURCE);
  await host.write(path.join(appSourceDir, "app.routes.ts"), APP_ROUTES_SOURCE);
  await host.write(
    path.join(appSourceDir, "plugin-registry.ts"),
    host.pluginRegistrySource || EMPTY_PLUGIN_REGISTRY_SOURCE
  );

  const origins = storybookOrigins(context.config);
  const repositoryUrl = await projectRepository(context);
  const indexHtml = buildIndexHtml({
    siteTitle,
    baseHref,
    customization,
    storybookOrigins: origins,
    snapshot,
    repositoryUrl,
  });
  await host.write(path.join(srcDir, "index.html"), indexHtml);
  await host.write(path.join(srcDir, "styles.css"), ANGULAR_STYLESHEET);
}

/**
 * @description Resolves the documented project's repository URL from its
 * `package.json`, normalizing git+ and git@github.com spellings and stripping
 * a trailing `.git`.
 * @summary Reads `repository` (string or `{ url }`) from the project's `package.json`, falling
 * back to `homepage`, and returns `undefined` when the file is unreadable, invalid JSON, or
 * carries no repository value.
 * @param {DocsBuildContext} context - the active build context.
 * @returns {Promise<string | undefined>} the normalized URL, or `undefined`.
 * @function projectRepository
 * @category Build
 * @memberOf module:docaf.build
 */
export async function projectRepository(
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
        : (pkg.repository?.url ?? pkg.homepage);
    if (!value) return undefined;
    return value
      .replace(/^git\+/, "")
      .replace(/^git@github\.com:/, "https://github.com/")
      .replace(/\.git$/, "");
  } catch {
    return undefined;
  }
}
