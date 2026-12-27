import type { DocsBuildContext } from "../DocsBuildTarget";
import type { DocsSnapshotV1 } from "../../snapshot/records";
import type { DocsPluginHostResult } from "../../plugins/types";

/**
 * @description Resolved customization options for the generated Angular docs site.
 * @summary Captures the logo reference copied into the app's public folder, the site title
 * override, the header navigation links, optional tracking HTML, the deterministically chosen
 * footer slogan, and the local/remote CSS stylesheets to link into the generated app.
 * @interface AngularDocsCustomization
 * @category Build
 * @memberOf module:docaf.build
 */
export interface AngularDocsCustomization {
  /** Logo URL or copied file name relative to the app's public assets, when configured. */
  logo?: string;
  /** Site title override; falls back to the documented project name. */
  title?: string;
  /** Header navigation links rendered by the docs shell. */
  navLinks: Array<{ label: string; url: string }>;
  /** Raw HTML snippet injected into the generated `index.html` head (for example analytics). */
  trackingCode?: string;
  /** Footer slogan selected for this build. */
  slogan?: string;
  /** Stylesheet hrefs (local copied files or `https://` URLs) linked into the generated app. */
  css: string[];
}

/**
 * @description Shared host contract passed through the Angular build pipeline stages.
 * @summary Bundles the build configuration and resolved package root, the mutable snapshot,
 * customization, and plugin state populated during preparation, and the injected filesystem
 * and process capabilities used by the validation, preparation, and build stages. Stages accept
 * this interface so the facade can supply a concrete {@link AngularBuildHostState} backed by
 * dynamic imports without coupling the stages to the facade class.
 * @interface AngularBuildHost
 * @category Build
 * @memberOf module:docaf.build
 */
export interface AngularBuildHost {
  /** Angular CLI build configuration (`production` or `development`). */
  readonly configuration: "production" | "development";
  /** Root directory of the installed `@decaf-ts/docaf` package. */
  readonly packageRoot: string;
  /** Timeout in milliseconds applied to spawned Angular CLI processes. */
  readonly installTimeoutMs: number;
  /** Snapshot loaded or mutated during preparation; `undefined` before it is read. */
  snapshot?: DocsSnapshotV1;
  /** Resolved customization, available once preparation has processed the project config. */
  customization?: AngularDocsCustomization;
  /** Allowlisted plugin host captured from the build context during preparation. */
  pluginHost?: DocsPluginHostResult;
  /** Generated source for the scaffold's `plugin-registry.ts`, empty when none staged. */
  pluginRegistrySource: string;
  /** Theme stylesheet hrefs contributed by allowlisted plugins. */
  pluginThemeLinks: string[];
  /** Top-level output directory holding the copied local Storybook catalog, when present. */
  storybookCatalogTopLevel?: string;
  /** Reads and validates the docs snapshot, caching it on the host. */
  readSnapshot(context: DocsBuildContext): Promise<DocsSnapshotV1>;
  /** Writes UTF-8 text content to a file, creating parent directories as needed. */
  write(file: string, content: string): Promise<void>;
  /** Serializes a value as pretty-printed JSON and writes it to a file. */
  writeJson(file: string, value: unknown): Promise<void>;
  /** Runs an executable and collects any warnings it reports. */
  run(
    executable: string,
    args: string[],
    cwd: string,
    warnings: string[]
  ): Promise<void>;
  /** Resolves the Angular CLI `ng.js` binary for the configured package root. */
  resolveNgBinary(): string;
  /** Resolves an esbuild-compatible bundler API for the configured package root. */
  resolveEsbuild(): {
    build(options: Record<string, unknown>): Promise<unknown>;
  };
}

/**
 * @description Callback surface used by {@link AngularBuildHostState} to delegate I/O and
 * process work back to the facade.
 * @summary Mirrors the methods of {@link AngularBuildHost}, letting the thin
 * `AngularDocsBuildTarget` facade wire the host to its own helpers and configuration while
 * the stages consume only the host interface.
 * @interface AngularBuildHostCallbacks
 * @category Build
 * @memberOf module:docaf.build
 */
export interface AngularBuildHostCallbacks {
  /** Reads and validates the snapshot for the given build context. */
  readSnapshot(context: DocsBuildContext): Promise<DocsSnapshotV1>;
  /** Writes UTF-8 text content to a file. */
  write(file: string, content: string): Promise<void>;
  /** Serializes a value as JSON and writes it to a file. */
  writeJson(file: string, value: unknown): Promise<void>;
  /** Runs an executable and collects warnings into the given array. */
  run(
    executable: string,
    args: string[],
    cwd: string,
    warnings: string[]
  ): Promise<void>;
  /** Resolves the Angular CLI binary path. */
  resolveNgBinary(): string;
  /** Resolves an esbuild-compatible bundler API. */
  resolveEsbuild(): {
    build(options: Record<string, unknown>): Promise<unknown>;
  };
}

/**
 * @description Mutable host state shared across the Angular build stages.
 * @summary Implements {@link AngularBuildHost} by storing the build configuration, resolved
 * package root, and timeout, holding the mutable snapshot/customization/plugin state populated
 * during preparation, and forwarding file, snapshot, process, and resolver operations to the
 * injected {@link AngularBuildHostCallbacks}.
 * @class AngularBuildHostState
 * @param {"production" | "development"} configuration - Angular CLI build configuration.
 * @param {string} packageRoot - Root directory of the installed `@decaf-ts/docaf` package.
 * @param {number} installTimeoutMs - Timeout in milliseconds for spawned processes.
 * @param {AngularBuildHostCallbacks} callbacks - Delegates for snapshot I/O, file writes,
 * process execution, and toolchain resolution.
 */
export class AngularBuildHostState implements AngularBuildHost {
  /** Snapshot loaded or mutated during preparation; `undefined` before it is read. */
  snapshot?: DocsSnapshotV1;
  /** Resolved customization, available once preparation has processed the project config. */
  customization?: AngularDocsCustomization;
  /**
   * Allowlisted plugin host prepared by the CLI orchestrator, captured from
   * `DocsBuildContext.plugins` during preparation.
   * Holds the resolved plugin packages plus their deterministic catalog; `undefined`
   * when no plugins are configured.
   */
  pluginHost?: DocsPluginHostResult;
  /** Generated source for the scaffold's `plugin-registry.ts`, empty when none staged. */
  pluginRegistrySource = "";
  /** Theme stylesheet hrefs contributed by allowlisted plugins. */
  pluginThemeLinks: string[] = [];
  /**
   * Top-level output entry holding the copied Storybook catalog for the current build.
   *
   * Recorded by the storybook wiring step as the first path segment of the
   * relative catalog copy location, and consulted when copying output so
   * cleanup preserves that directory alongside
   * the historical literal `storybook` entry. `undefined` when no local catalog was copied, for
   * example when the project has no `storybook-static`, the configured prefix is remote, or the
   * base href yields no relative copy location.
   */
  storybookCatalogTopLevel?: string;

  /**
   * @description Creates the shared host state from the build configuration and callbacks.
   * @summary Stores the configuration values on readonly fields and keeps the callbacks private
   * for delegation. Initial mutable state (snapshot, customization, plugin data) starts empty.
   * @param {"production" | "development"} configuration - Angular CLI build configuration.
   * @param {string} packageRoot - Root directory of the installed `@decaf-ts/docaf` package.
   * @param {number} installTimeoutMs - Timeout in milliseconds for spawned processes.
   * @param {AngularBuildHostCallbacks} callbacks - Delegates for I/O and toolchain resolution.
   */
  constructor(
    /** Angular CLI build configuration (`production` or `development`). */
    readonly configuration: "production" | "development",
    /** Root directory of the installed `@decaf-ts/docaf` package. */
    readonly packageRoot: string,
    /** Timeout in milliseconds applied to spawned Angular CLI processes. */
    readonly installTimeoutMs: number,
    private readonly callbacks: AngularBuildHostCallbacks
  ) {}

  /**
   * @description Delegates snapshot loading and validation to the host callbacks.
   * @summary Returns the cached snapshot when already present, otherwise reads and validates the
   * snapshot file named by the context and caches it on this host.
   * @param {DocsBuildContext} context - The build context providing the snapshot path.
   * @returns {Promise<DocsSnapshotV1>} The validated docs snapshot.
   */
  readSnapshot(context: DocsBuildContext): Promise<DocsSnapshotV1> {
    return this.callbacks.readSnapshot(context);
  }

  /**
   * @description Delegates a UTF-8 file write to the host callbacks.
   * @param {string} file - Destination file path.
   * @param {string} content - Text content to write.
   * @returns {Promise<void>} Resolves when the file is written.
   */
  write(file: string, content: string): Promise<void> {
    return this.callbacks.write(file, content);
  }

  /**
   * @description Delegates a pretty-printed JSON file write to the host callbacks.
   * @param {string} file - Destination file path.
   * @param {unknown} value - Value to serialize as JSON.
   * @returns {Promise<void>} Resolves when the file is written.
   */
  writeJson(file: string, value: unknown): Promise<void> {
    return this.callbacks.writeJson(file, value);
  }

  /**
   * @description Delegates a spawned process run to the host callbacks.
   * @param {string} executable - Script or binary to run.
   * @param {string[]} args - Arguments passed to the executable.
   * @param {string} cwd - Working directory for the process.
   * @param {string[]} warnings - Array collecting warnings reported by the process.
   * @returns {Promise<void>} Resolves when the process exits successfully.
   */
  run(
    executable: string,
    args: string[],
    cwd: string,
    warnings: string[]
  ): Promise<void> {
    return this.callbacks.run(executable, args, cwd, warnings);
  }

  /**
   * @description Delegates resolution of the Angular CLI binary to the host callbacks.
   * @returns {string} Absolute path to the Angular CLI `ng.js` entrypoint.
   */
  resolveNgBinary(): string {
    return this.callbacks.resolveNgBinary();
  }

  /**
   * @description Delegates resolution of an esbuild-compatible bundler to the host callbacks.
   * @returns {{ build(options: Record<string, unknown>): Promise<unknown> }} The bundler API.
   */
  resolveEsbuild(): {
    build(options: Record<string, unknown>): Promise<unknown>;
  } {
    return this.callbacks.resolveEsbuild();
  }
}
