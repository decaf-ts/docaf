import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { DocsBuildContext } from "../build/DocsBuildTarget";
import { DocsDatabase } from "../database/DocsDatabase";
import { DocumentationCompiler } from "../generator/compiler/DocumentationCompiler";
import { DocsBuildError } from "../generator/diagnostics";
import {
  DocsTableNames,
  stableHash,
  stableStringify,
  validateDocsSnapshot,
  type DocsSnapshotV1,
} from "../snapshot";
import { buildDocsPluginHost } from "../plugins/host";
import { writePluginsCatalog } from "../plugins/catalog";
import type { DocsPluginHostResult } from "../plugins/types";
import { resolveDocsInputs } from "./inputs";
import { createBuildTarget, selectTargets, supportedRenderers } from "./targets";
import type {
  DocsOperationSummary,
  DocsTargetSummary,
  ResolvedDocsConfig,
  ResolvedDocsTarget,
} from "./types";

interface PreparedSnapshot {
  snapshot: DocsSnapshotV1;
  cacheHit: boolean;
  fingerprint: string;
  warnings: string[];
  plugins?: DocsPluginHostResult;
}

function countsOf(snapshot: DocsSnapshotV1): Record<string, number> {
  return Object.fromEntries(
    DocsTableNames.map((table) => [
      table,
      Array.isArray(snapshot.tables[table]) ? snapshot.tables[table].length : 0,
    ])
  );
}

async function writeJsonAtomic(
  filePath: string,
  value: unknown
): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  try {
    await fs.rename(temporary, filePath);
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
}

async function readCachedSnapshot(
  config: ResolvedDocsConfig,
  fingerprint: string
): Promise<DocsSnapshotV1 | undefined> {
  try {
    const manifest = JSON.parse(
      await fs.readFile(config.storage.manifestPath, "utf8")
    ) as { fingerprint?: string; schemaVersion?: number };
    if (manifest.fingerprint !== fingerprint) return undefined;
    const snapshot = JSON.parse(
      await fs.readFile(config.storage.snapshotPath, "utf8")
    ) as DocsSnapshotV1;
    validateDocsSnapshot(snapshot);
    return snapshot;
  } catch {
    return undefined;
  }
}

async function publishStaging(
  staging: string,
  output: string
): Promise<void> {
  const backup = `${output}.previous-${process.pid}`;
  await fs.rm(backup, { recursive: true, force: true });
  const hadOutput = existsSync(output);
  if (hadOutput) await fs.rename(output, backup);
  try {
    await fs.rename(staging, output);
  } catch (error) {
    if (hadOutput) await fs.rename(backup, output).catch(() => undefined);
    throw error;
  }
  if (hadOutput) await fs.rm(backup, { recursive: true, force: true });
}

/**
 * @description Orchestrates the TDS §13.4 docs pipeline from the CLI.
 * @summary Extracts once, publishes once, and snapshots once, then compiles each selected
 * target in an isolated staging directory and publishes it atomically. A failed target never
 * touches an existing output and never mutates the shared snapshot (enforced by hashing the
 * snapshot before and after the target builds). Reuses the cached snapshot when the inputs
 * fingerprint matches the build-cache manifest.
 * @class DocsCliOrchestrator
 * @memberOf module:docaf.cli
 * @param {ResolvedDocsConfig} config - The resolved docs configuration driving every step.
 */
export class DocsCliOrchestrator {
  private readonly config: ResolvedDocsConfig;

  constructor(config: ResolvedDocsConfig) {
    this.config = config;
  }

  /**
   * Runs the pipeline in snapshot mode.
   *
   * Extracts and publishes the docs and writes the target-independent snapshot
   * (reusing the cache when possible) without building any renderer target.
   * @returns {Promise<DocsOperationSummary>} The operation summary, including counts and the
   * snapshot path; `targets` is always empty for this mode.
   * @throws {DocsBuildError} When source selection, extraction, or snapshot validation fails.
   */
  async snapshot(): Promise<DocsOperationSummary> {
    const started = Date.now();
    const prepared = await this.prepareSnapshot();
    return this.summary("snapshot", started, prepared, []);
  }

  /**
   * Runs the full pipeline: snapshot, then build every selected target.
   *
   * Prepares (or reuses) the snapshot, selects the targets to build, runs each target
   * into an isolated staging directory that is published atomically on success, and verifies
   * that no target mutated the shared snapshot. When no renderer is requested, all configured
   * targets are built.
   * @param {string[]} [requestedRenderers] - Optional renderer names restricting the build;
   * each must be supported and have a configured target.
   * @returns {Promise<DocsOperationSummary>} The operation summary with one
   * {@link DocsTargetSummary} per built target.
   * @throws {DocsBuildError} When no target is selected, a renderer is unsupported or
   * unconfigured, a target build fails, or the snapshot was mutated during the build.
   */
  async build(
    requestedRenderers?: readonly string[]
  ): Promise<DocsOperationSummary> {
    const started = Date.now();
    const prepared = await this.prepareSnapshot();
    const targets = selectTargets(this.config, requestedRenderers);
    if (!targets.length) {
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCAF_NO_TARGETS",
          message: `No docs targets selected. Supported renderers: ${supportedRenderers().join(
            ", "
          )}.`,
        },
      ]);
    }

    const snapshotBefore = stableHash(
      await fs.readFile(this.config.storage.snapshotPath, "utf8")
    );
    const summaries: DocsTargetSummary[] = [];
    for (const target of targets) {
      summaries.push(await this.runTarget(target, prepared.plugins));
    }
    const snapshotAfter = stableHash(
      await fs.readFile(this.config.storage.snapshotPath, "utf8")
    );
    if (snapshotBefore !== snapshotAfter) {
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCAF_SNAPSHOT_MUTATED",
          message:
            "A target build modified the shared docs snapshot. Targets must read the snapshot produced by extraction/publication and never rewrite it (REN-08).",
        },
      ]);
    }

    return this.summary("build", started, prepared, summaries);
  }

  private async prepareSnapshot(): Promise<PreparedSnapshot> {
    const inputs = resolveDocsInputs(this.config);
    const plugins = await this.preparePlugins();
    const fingerprint = plugins
      ? stableHash(
          stableStringify({
            inputs: inputs.fingerprint,
            plugins: plugins.catalog.digest,
          })
        )
      : inputs.fingerprint;
    if (plugins) {
      await writePluginsCatalog(
        this.config.storage.pluginsPath ?? plugins.catalogPath,
        plugins.catalog
      );
    }
    const cached = await readCachedSnapshot(this.config, fingerprint);
    if (cached) {
      return {
        snapshot: cached,
        cacheHit: true,
        fingerprint,
        warnings: [],
        plugins,
      };
    }

    const database = new DocsDatabase();
    const compiler = new DocumentationCompiler({
      project: this.config.project,
      rootNames: inputs.files.map((file) => file.absolute),
      compilerOptions: inputs.compilerOptions,
      database,
      generatorPlugins: plugins?.generators ?? [],
      storybookUrl: this.config.storybook?.url,
      storybookOrigins: this.config.storybook?.origins ?? [],
      storybookIdMap: this.config.storybook?.idMap,
      publisher: {
        includePrivate: this.config.publisher.includePrivate,
        tutorials: this.config.tutorials,
      },
      snapshot: {
        id: `docs-${fingerprint}`,
        sourceRevision: fingerprint,
      },
    });
    const result = await compiler.build(database);
    const snapshot = result.snapshot;

    await writeJsonAtomic(this.config.storage.snapshotPath, snapshot);
    await writeJsonAtomic(this.config.storage.manifestPath, {
      fingerprint,
      schemaVersion: snapshot.schemaVersion,
      generatedAt: new Date().toISOString(),
      project: snapshot.project,
      snapshot: path.basename(this.config.storage.snapshotPath),
      counts: countsOf(snapshot),
    });

    return {
      snapshot,
      cacheHit: false,
      fingerprint,
      warnings: result.extraction.diagnostics.warnings.map(
        (diagnostic) => `${diagnostic.code}: ${diagnostic.message}`
      ),
      plugins,
    };
  }

  /**
   * Resolves the configured plugin allowlist into a build-time plugin host.
   *
   * Returns `undefined` when no plugins are configured. Otherwise resolves the allowlisted plugin
   * packages and builds their deterministic catalog (honoring the configured catalog path, the
   * storage plugin path, or a default under the snapshot directory) so the catalog can feed both
   * the snapshot fingerprint and each target's {@link DocsBuildContext.plugins}.
   * @returns {Promise<DocsPluginHostResult | undefined>} The resolved plugin host, or `undefined`
   * when the allowlist is empty.
   */
  private async preparePlugins(): Promise<DocsPluginHostResult | undefined> {
    const configured = this.config.plugins;
    if (!configured?.allowlist.length) return undefined;
    const catalogPath =
      configured.catalogPath ??
      this.config.storage.pluginsPath ??
      path.join(this.config.storage.snapshotDirectory, "plugins.json");
    return buildDocsPluginHost({
      root: this.config.root,
      allowlist: configured.allowlist,
      settings: configured.settings,
      snapshotDirectory: this.config.storage.snapshotDirectory,
      catalogPath,
      docafPackageRoot: this.config.packageRoot,
    });
  }

  /**
   * Runs one resolved target through its validate/prepare/build lifecycle in staging.
   *
   * Creates the target from the resolved config, builds a {@link DocsBuildContext} rooted at the
   * project with a per-target staging output directory, and runs validate, prepare, and build
   * before atomically publishing staging to the target's output. The prepared plugin host from
   * {@link DocsCliOrchestrator.preparePlugins}, passed here from the prepared snapshot, is
   * attached to the context as {@link DocsBuildContext.plugins} - that is how each build target
   * receives the allowlisted plugin packages and deterministic catalog. A failed target removes
   * its staging directory and rethrows, leaving any previously published output untouched.
   * @param {ResolvedDocsTarget} target - The resolved renderer target to build.
   * @param {DocsPluginHostResult} [plugins] - The prepared plugin host; omitted when no plugins
   * are configured.
   * @returns {Promise<DocsTargetSummary>} Summary of the published target (renderer, output
   * directory, files, duration, and warnings).
   * @throws {DocsBuildError} When validation, preparation, or the build fails, or when staging
   * cannot be published.
   */
  private async runTarget(
    target: ResolvedDocsTarget,
    plugins?: DocsPluginHostResult
  ): Promise<DocsTargetSummary> {
    const buildTarget = createBuildTarget(target, {
      packageRoot: this.config.packageRoot,
      configuration: target.configuration,
    });
    const output = target.output;
    const staging = path.join(
      path.dirname(output),
      `.${path.basename(output)}.staging-${process.pid}-${buildTarget.id}`
    );
    await fs.mkdir(path.dirname(output), { recursive: true });
    await fs.rm(staging, { recursive: true, force: true });

    const context: DocsBuildContext = {
      projectRoot: this.config.root,
      outputDirectory: staging,
      snapshotPath: this.config.storage.snapshotPath,
      config: {
        project: this.config.project,
        components: { extractors: ["angular"] },
        publisher: this.config.publisher,
        customization: this.config.customization,
        storybook: this.config.storybook,
        output: { directory: output, baseHref: target.baseHref },
      },
      components: [],
      previews: [],
      layouts: [],
      ...(plugins ? { plugins } : {}),
    };

    try {
      await buildTarget.validate(context);
      await buildTarget.prepare(context);
      const result = await buildTarget.build(context);
      await publishStaging(staging, output);
      return {
        renderer: target.renderer,
        output,
        files: result.files,
        durationMs: result.durationMs,
        warnings: result.warnings,
      };
    } catch (error) {
      await fs.rm(staging, { recursive: true, force: true });
      throw error;
    }
  }

  private summary(
    mode: "build" | "snapshot",
    started: number,
    prepared: PreparedSnapshot,
    targets: DocsTargetSummary[]
  ): DocsOperationSummary {
    return {
      mode,
      project: this.config.project,
      snapshotPath: this.config.storage.snapshotPath,
      cacheHit: prepared.cacheHit,
      fingerprint: prepared.fingerprint,
      counts: countsOf(prepared.snapshot),
      targets,
      warnings: prepared.warnings,
      ...(prepared.plugins
        ? {
            plugins: {
              count: prepared.plugins.plugins.length,
              ids: prepared.plugins.plugins
                .map((plugin) => plugin.manifest.id)
                .sort(),
              digest: prepared.plugins.catalog.digest,
              catalogPath: prepared.plugins.catalogPath,
            },
          }
        : {}),
      durationMs: Date.now() - started,
      snapshot: prepared.snapshot,
    };
  }
}
