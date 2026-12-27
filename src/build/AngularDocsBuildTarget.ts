import type {
  DocsBuildContext,
  DocsBuildResult,
  DocsBuildTarget,
} from "./DocsBuildTarget";
import { resolveDocafPackageRoot } from "../package-root";
import {
  AngularBuildHostState,
  type AngularDocsCustomization,
} from "./angular/angular-build-host";
import { writeFile, writeJsonFile } from "./angular/angular-file-io";
import {
  resolveEsbuild,
  resolveNgBinary,
  runAngularProcess,
} from "./angular/angular-build-process";
import { ANGULAR_STYLESHEET } from "./angular/angular-stylesheet";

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
  /** Stable identifier of the Angular docs build target. */
  readonly id = "angular";
  /** Renderer flavour matched by the `--renderer angular` CLI option. */
  readonly rendererFlavour = "angular";

  /** Angular CLI build configuration used by the spawned build. */
  private readonly configuration: "production" | "development";
  /** Root of the installed `@decaf-ts/docaf` package used to locate runtime assets and tools. */
  private readonly packageRoot: string;
  /** Timeout in milliseconds applied to spawned Angular CLI processes. */
  private readonly installTimeoutMs: number;
  /** Shared host state passed to the validation, preparation, and build stages. */
  private readonly state: AngularBuildHostState;

  /**
   * @description Exposes the resolved customization stored on the shared host state.
   * @returns {AngularDocsCustomization | undefined} The customization, or `undefined` before
   * preparation has resolved it.
   */
  private get customization(): AngularDocsCustomization | undefined {
    return this.state.customization;
  }

  /**
   * @description Updates the customization stored on the shared host state.
   * @param {AngularDocsCustomization | undefined} value - The customization to store.
   */
  private set customization(value: AngularDocsCustomization | undefined) {
    this.state.customization = value;
  }

  constructor(options: AngularDocsBuildTargetOptions = {}) {
    this.configuration = options.configuration ?? "production";
    this.packageRoot =
      options.packageRoot ?? resolveDocafPackageRoot(process.cwd());
    this.installTimeoutMs = options.installTimeoutMs ?? 15 * 60 * 1000;
    this.state = new AngularBuildHostState(
      this.configuration,
      this.packageRoot,
      this.installTimeoutMs,
      {
        readSnapshot: async (context) => {
          const { readSnapshot } = await import("./angular/angular-snapshot");
          return readSnapshot(this.state, context);
        },
        write: (file, content) => writeFile(file, content),
        writeJson: (file, value) => writeJsonFile(file, value),
        run: (executable, args, cwd, warnings) =>
          this.run(executable, args, cwd, warnings),
        resolveNgBinary: () => this.resolveNgBinary(),
        resolveEsbuild: () => this.resolveEsbuild(),
      }
    );
  }

  /**
   * @description Validates that the environment can build the Angular docs application.
   * @summary Checks that every package in the target's required set (Angular, Ionic, and
   * `@decaf-ts/for-angular`) is resolvable from the project root, falling back to the docaf
   * package root, and rejects contexts that request cross-framework previews, which this
   * target does not support. Delegates to {@link validateAngularTarget} from the validation
   * stage module, loaded lazily so the facade does not eagerly import the build toolchain.
   * @param {DocsBuildContext} context - The build context to validate against.
   * @returns {Promise<void>} Resolves when the environment and preview configuration are supported.
   * @throws {DocsBuildError} When a required dependency cannot be resolved or cross-framework
   * previews are enabled.
   */
  async validate(context: DocsBuildContext): Promise<void> {
    const { validateAngularTarget } =
      await import("./angular/angular-validation-stage");
    await validateAngularTarget(this.state, context);
  }

  /**
   * @description Reads the snapshot and scaffolds the throwaway Angular application.
   * @summary Embeds the docs snapshot in the app's public assets as a single `snapshot.js` data
   * script (no separate `snapshot.json`) and emits the `en.js` i18n data script, both consumed
   * by the file-protocol runtime, writes the app scaffold (angular.json, tsconfig, main.ts,
   * root component, app config, routes, index.html, styles, preview registry with synthetic
   * preview components), copies i18n assets, and links `node_modules` into the scaffold when the
   * project layout allows it. The scaffold lives under `<output>/.docaf-angular-app`.
   *
   * When the context carries an allowlisted plugin host, preparation also runs the plugin steps
   * via {@link preparePluginResources}: plugin static assets are copied to
   * `assets/plugins/<pluginId>`, theme stylesheets are registered for the generated
   * `index.html`, locale namespaces are merged into the `en.js` data script, the catalog is
   * written to `assets/plugins/plugins.json`, and a generated `plugin-registry.ts` is staged for
   * {@link writeProjectFiles}.
   * @param {DocsBuildContext} context - The build context to prepare from.
   * @returns {Promise<void>} Resolves when the scaffold is ready for `build`.
   * @throws {DocsBuildError} When the snapshot is missing or invalid, or scaffold files
   * cannot be written.
   */
  async prepare(context: DocsBuildContext): Promise<void> {
    const { AngularPrepareStage } =
      await import("./angular/angular-prepare-stage");
    await new AngularPrepareStage(this.state).prepare(context);
  }

  /**
   * @description Builds the scaffolded Angular application and publishes the browser output.
   * @summary Spawns the resolved `ng build` with the configured build configuration inside the
   * scaffold, then applies the file-protocol-safe post-processing: rebundles the runtime chunks
   * as classic (non-module) scripts, converts the snapshot/i18n payloads into plain data
   * scripts, injects the history-shim needed for hash routing under `file://`, and rewrites the
   * static `index.html` (relative base href, classic script tags, no module preload hints).
   * Finally the produced `dist/browser` output is copied into `context.outputDirectory`, and
   * the collected warnings are returned with the result. Delegates to {@link AngularBuildStage}.
   * @param {DocsBuildContext} context - The build context to build with.
   * @returns {Promise<DocsBuildResult>} The generated files, duration, and warnings; the
   * `outputDirectory` is the context's, not the scaffold's.
   * @throws {DocsBuildError} When the Angular build fails, exceeds the configured timeout, or
   * the produced output cannot be copied.
   */
  async build(context: DocsBuildContext): Promise<DocsBuildResult> {
    const { AngularBuildStage } = await import("./angular/angular-build-stage");
    return new AngularBuildStage(this.state).build(context);
  }

  /**
   * @description Delegates dependency-linking for the scaffold to the dependencies module.
   * @summary Lazily loads {@link ensureDependencies} and ensures the scaffold can resolve its
   * Angular dependencies from the docaf package or a parent `node_modules`.
   * @param {string} appDir - Root of the scaffolded Angular application.
   * @returns {Promise<void>} Resolves when dependency resolution has been prepared.
   */
  private async ensureDependencies(appDir: string): Promise<void> {
    const { ensureDependencies } =
      await import("./angular/angular-dependencies");
    await ensureDependencies(this.state, appDir);
  }

  /**
   * @description Delegates component source resolution to the preview stage module.
   * @summary Lazily loads {@link componentSource} to locate a documented component's source
   * file inside the project or docaf package roots.
   * @param {DocsBuildContext} context - The active build context.
   * @param {string | undefined} sourceFile - The component's recorded source path.
   * @returns {Promise<string | undefined>} The resolved absolute path, or `undefined`.
   */
  private async componentSource(
    context: DocsBuildContext,
    sourceFile: string | undefined
  ): Promise<string | undefined> {
    const { componentSource } = await import("./angular/angular-preview-stage");
    return componentSource(this.state, context, sourceFile);
  }

  /**
   * @description Delegates classic-script bundling to a lazily loaded build stage.
   * @param {string} distDir - The Angular browser output directory.
   * @returns {Promise<void>} Resolves when the single classic `main.js` bundle is produced.
   */
  private async bundleClassicScripts(distDir: string): Promise<void> {
    const { AngularBuildStage } = await import("./angular/angular-build-stage");
    await new AngularBuildStage(this.state).bundleClassicScripts(distDir);
  }

  /**
   * @description Delegates static index rewriting to a lazily loaded build stage.
   * @param {DocsBuildContext} context - The active build context.
   * @param {string} distDir - The Angular browser output directory.
   * @returns {Promise<void>} Resolves when the index and file-protocol shim are written.
   */
  private async rewriteStaticIndex(
    context: DocsBuildContext,
    distDir: string
  ): Promise<void> {
    const { AngularBuildStage } = await import("./angular/angular-build-stage");
    await new AngularBuildStage(this.state).rewriteStaticIndex(
      context,
      distDir
    );
  }

  /**
   * @description Delegates browser output copying to a lazily loaded build stage.
   * @param {string} distDir - The Angular browser output directory.
   * @param {string} outputDirectory - The final site output directory.
   * @returns {Promise<string[]>} Sorted relative paths of the copied files.
   */
  private async copyDist(
    distDir: string,
    outputDirectory: string
  ): Promise<string[]> {
    const { AngularBuildStage } = await import("./angular/angular-build-stage");
    return new AngularBuildStage(this.state).copyDist(distDir, outputDirectory);
  }

  /**
   * @description Runs a spawned process using the configured timeout.
   * @param {string} executable - Script or binary to execute.
   * @param {string[]} args - Arguments passed to the executable.
   * @param {string} cwd - Working directory for the process.
   * @param {string[]} warnings - Array collecting warnings reported by the process.
   * @returns {Promise<void>} Resolves when the process exits successfully.
   */
  private run(
    executable: string,
    args: string[],
    cwd: string,
    warnings: string[]
  ): Promise<void> {
    return runAngularProcess(
      executable,
      args,
      cwd,
      warnings,
      this.installTimeoutMs
    );
  }

  /**
   * @description Resolves the Angular CLI binary for the configured package root.
   * @returns {string} Absolute path to the Angular CLI `ng.js` entrypoint.
   */
  private resolveNgBinary(): string {
    return resolveNgBinary(this.packageRoot);
  }

  /**
   * @description Resolves an esbuild-compatible bundler for the configured package root.
   * @returns {{ build(options: Record<string, unknown>): Promise<unknown> }} The bundler API.
   */
  private resolveEsbuild(): {
    build(options: Record<string, unknown>): Promise<unknown>;
  } {
    return resolveEsbuild(this.packageRoot);
  }

  /**
   * @description Returns the generated Angular application stylesheet source.
   * @returns {string} The Docaf Angular stylesheet defining themes and layout rules.
   */
  private stylesheet(): string {
    return ANGULAR_STYLESHEET;
  }
}
