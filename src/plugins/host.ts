import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import {
  collectContributions,
  collectPluginContributions,
  withPluginId,
  type GeneratorContribution,
  type PluginBundle,
  type PluginContext,
  type PluginContribution,
  type PluginDefinition,
} from "@decaf-ts/integrations/plugins/sdk";
import { DocsBuildError, type DocsDiagnostic } from "../generator/diagnostics";
import type {
  DocsGeneratorConstructor,
  DocsGeneratorRegistration,
} from "../generator/generator";
import { buildPluginsCatalog } from "./catalog";
import { createDocsPluginContext } from "./context";
import { checkPluginPeers, resolveHostPluginVersions } from "./peer";
import { DocsPluginRegistry } from "./registry";
import { resolveDocsPluginPackage } from "./resolver";
import type {
  DocsPluginHostOptions,
  DocsPluginHostResult,
  DocsPluginModule,
  DocsPluginModuleLoader,
  DocsPluginPackage,
} from "./types";

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function isPluginDefinition(value: unknown): value is PluginDefinition {
  return isObject(value) && typeof value.id === "string" && typeof value.setup === "function";
}

function isPluginBundle(value: unknown): value is PluginBundle {
  return isObject(value) && typeof value.name === "string" && typeof value.register === "function";
}

function definitionValues(module: DocsPluginModule): Array<PluginDefinition | PluginBundle> {
  const candidates: unknown[] = [];
  const queue: unknown[] = [module];
  if (isObject(module.default)) queue.push(module.default);
  for (const value of Object.values(module)) {
    if (isObject(value) && value !== module) candidates.push(value);
  }
  if (isObject(module.default)) {
    for (const value of Object.values(module.default)) {
      if (isObject(value)) candidates.push(value);
    }
  }
  queue.push(...candidates);
  const seen = new Set<unknown>();
  const definitions: Array<PluginDefinition | PluginBundle> = [];
  for (const value of queue) {
    if (seen.has(value)) continue;
    seen.add(value);
    if (isPluginDefinition(value) || isPluginBundle(value)) definitions.push(value);
  }
  return definitions;
}

async function runDefinition(
  definition: PluginDefinition | PluginBundle,
  context: PluginContext
): Promise<void> {
  if (isPluginDefinition(definition)) {
    const result = definition.setup(context);
    if (result && typeof (result as Promise<unknown>).then === "function") {
      const resolved = await (result as Promise<void | (() => void)>);
      if (typeof resolved === "function") context.effect(resolved);
    } else if (typeof result === "function") {
      context.effect(result);
    }
    return;
  }
  await definition.register(context);
}

function registerCollected(
  registry: DocsPluginRegistry,
  contributions: readonly PluginContribution[]
): void {
  for (const contribution of contributions) registry.register(contribution);
}

function generatorHandlerFactories(
  module: DocsPluginModule
): Map<string, DocsGeneratorConstructor> {
  const factories = new Map<string, DocsGeneratorConstructor>();
  const visit = (value: unknown): void => {
    if (typeof value === "function") {
      const factory = value as DocsGeneratorConstructor;
      const name = (value as { name?: string }).name;
      if (name) factories.set(name, factory);
      let contributions: PluginContribution[] = [];
      try {
        contributions = collectPluginContributions(value as never);
      } catch {
        contributions = [];
      }
      for (const contribution of contributions) {
        if (contribution.kind === "generator" && contribution.handler) {
          factories.set(contribution.handler, factory);
        }
      }
      return;
    }
    if (isObject(value)) {
      for (const nested of Object.values(value)) visit(nested);
    }
  };
  visit(module);
  return factories;
}

/**
 * @description Builds the diagnostic for a generator contribution with no matching export.
 * @summary Produced with code `DOCAF_PLUGIN_GENERATOR_HANDLER_MISSING` when a plugin registers a
 * `generator` contribution whose `handler` names a class the plugin module does not export. The
 * message names the plugin, the contribution id, and the missing handler, and explains that the
 * handler class must be exported under that exact name.
 * @function missingGeneratorHandler
 * @param {DocsPluginPackage} plugin - The plugin package whose contribution could not be resolved.
 * @param {GeneratorContribution} contribution - The generator contribution with the unresolved handler name.
 * @returns {DocsDiagnostic} An error diagnostic describing the missing handler.
 * @memberOf module:docaf
 */
function missingGeneratorHandler(
  plugin: DocsPluginPackage,
  contribution: GeneratorContribution
): DocsDiagnostic {
  return {
    severity: "error",
    code: "DOCAF_PLUGIN_GENERATOR_HANDLER_MISSING",
    message: `Plugin "${plugin.manifest.id}" (${plugin.spec}) registers generator contribution "${contribution.id}" with handler "${contribution.handler}", but the plugin module does not export a constructable handler by that name. Export the handler class and set "handler" to its exported name.`,
  };
}

/**
 * @description Sets up one loaded plugin module and collects its generator registrations.
 * @summary Creates the plugin-scoped {@link PluginContext}, registers every contribution the module
 * exports into the shared {@link DocsPluginRegistry}, and runs the module's plugin definitions and
 * bundles. It then resolves each `generator` contribution owned by this plugin to a constructable
 * handler class exported by name from the module and returns one
 * {@link DocsGeneratorRegistration} per contribution, carrying the contribution's `phase` and
 * `order`. A generator contribution whose `handler` cannot be resolved aborts with a
 * {@link DocsBuildError} carrying `DOCAF_PLUGIN_GENERATOR_HANDLER_MISSING`.
 * @function setupPluginModule
 * @param {DocsPluginModule} module - The loaded plugin module exports.
 * @param {DocsPluginRegistry} registry - The shared registry the plugin contributes to.
 * @param {DocsPluginPackage} plugin - The resolved package (id, manifest, entry) being set up.
 * @param {Record<string, unknown>} [settings] - Optional plugin settings forwarded into the plugin context.
 * @returns {Promise<DocsGeneratorRegistration[]>} The generator registrations contributed by this plugin.
 * @throws {DocsBuildError} When a generator contribution has no exported handler class by the declared name.
 * @memberOf module:docaf
 */
export async function setupPluginModule(
  module: DocsPluginModule,
  registry: DocsPluginRegistry,
  plugin: DocsPluginPackage,
  settings?: Record<string, unknown>
): Promise<DocsGeneratorRegistration[]> {
  const context = createDocsPluginContext({
    pluginId: plugin.manifest.id,
    apiVersion: plugin.manifest.apiVersion,
    registry,
    settings,
  });
  const sources: unknown[] = Object.values(module);
  if (isObject(module.default)) {
    sources.push(...Object.values(module.default));
  }
  const contributions = withPluginId(
    collectContributions(sources as never),
    plugin.manifest.id
  );
  registerCollected(registry, contributions);
  for (const definition of definitionValues(module)) {
    await runDefinition(definition, context);
  }

  const factories = generatorHandlerFactories(module);
  const generators: DocsGeneratorRegistration[] = [];
  for (const contribution of registry.list()) {
    if (contribution.kind !== "generator") continue;
    if (contribution.pluginId !== plugin.manifest.id) continue;
    const generator = contribution as GeneratorContribution;
    const handler = factories.get(generator.handler);
    if (!handler) throw new DocsBuildError([missingGeneratorHandler(plugin, generator)]);
    generators.push({
      id: generator.id,
      pluginId: plugin.manifest.id,
      phase: generator.phase,
      order: generator.order,
      handler,
    });
  }
  return generators;
}

/**
 * @description Matches plugin entry paths that are TypeScript source.
 * @summary Identifies module entries ending in `.ts`, `.tsx`, `.mts`, or `.cts` so the default
 * loader transpiles them with the TypeScript compiler instead of importing pre-compiled
 * JavaScript. The match is case-insensitive to tolerate platform-specific extension casing.
 * @const TYPESCRIPT_ENTRY
 * @memberOf module:docaf
 */
const TYPESCRIPT_ENTRY = /\.(?:ts|tsx|mts|cts)$/i;

/**
 * @description Imports a TypeScript-source plugin entry by transpiling it to a temporary ES module.
 * @summary Reads the entry, transpiles it with the TypeScript compiler (experimental decorators,
 * ESNext modules, bundler resolution) so `@Component` decorators survive for Angular AOT, writes
 * the result to a sibling temporary `.mjs` file named from a content digest and the current
 * process, imports that file to collect its exports and run `setup` (the host never renders in
 * Node), then removes the temporary file in a `finally` block. This lets the host retain plugin
 * definitions authored directly in `.ts`/`.tsx` without a separate build step. Only single-file
 * entries are supported: plugins whose entry imports sibling TypeScript modules must ship
 * compiled output instead. JavaScript entries are imported directly by the default loader.
 * @param {string} entryPath - Absolute path to the TypeScript plugin entry to import.
 * @returns {Promise<DocsPluginModule>} The exports collected from the transpiled module.
 * @function importTypeScriptEntry
 * @memberOf module:docaf
 */
async function importTypeScriptEntry(
  entryPath: string
): Promise<DocsPluginModule> {
  const transpiled = ts.transpileModule(fs.readFileSync(entryPath, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      experimentalDecorators: true,
      emitDecoratorMetadata: false,
      esModuleInterop: true,
      isolatedModules: true,
    },
    fileName: entryPath,
  }).outputText;
  const digest = createHash("sha256")
    .update(transpiled)
    .digest("hex")
    .slice(0, 12);
  const temporary = path.join(
    path.dirname(entryPath),
    `.docaf-host-${digest}-${process.pid}.mjs`
  );
  fs.writeFileSync(temporary, transpiled, "utf8");
  try {
    return (await import(pathToFileURL(temporary).href)) as DocsPluginModule;
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

/**
 * @description Default plugin module loader used when the host options do not supply one.
 * @summary Branches on the entry extension: TypeScript sources are transpiled and imported by
 * {@link importTypeScriptEntry}, while every other entry is imported directly through a `file://`
 * URL, so pre-compiled JavaScript plugins keep loading unchanged.
 * @const defaultLoader
 * @memberOf module:docaf
 */
const defaultLoader: DocsPluginModuleLoader = async (entryPath) =>
  TYPESCRIPT_ENTRY.test(entryPath)
    ? importTypeScriptEntry(entryPath)
    : ((await import(pathToFileURL(entryPath).href)) as DocsPluginModule);

function loadFailure(plugin: DocsPluginPackage, error: unknown): DocsDiagnostic {
  return {
    severity: "error",
    code: "DOCAF_PLUGIN_LOAD_FAILED",
    message: `Failed to load plugin "${plugin.manifest.id}" (${plugin.spec}) from ${plugin.entryPath}: ${
      error instanceof Error ? error.message : String(error)
    }`,
  };
}

function setupFailure(plugin: DocsPluginPackage, error: unknown): DocsDiagnostic {
  return {
    severity: "error",
    code: "DOCAF_PLUGIN_SETUP_FAILED",
    message: `Plugin "${plugin.manifest.id}" (${plugin.spec}) failed during setup: ${
      error instanceof Error ? error.message : String(error)
    }`,
  };
}

function hostErrors(diagnostics: readonly DocsDiagnostic[]): DocsBuildError {
  return new DocsBuildError(diagnostics);
}

/**
 * @description Builds the plugin host for a docs build: resolves, peer-checks, loads, and
 * registers every explicitly allowlisted plugin, then returns the assembled catalog.
 * @summary Returns `undefined` when the allowlist is empty, so no plugin work is done. Otherwise
 * it resolves each allowlisted spec through {@link resolveDocsPluginPackage} and rejects duplicate
 * plugin ids. When `docafPackageRoot` is provided it resolves the installed host versions with
 * {@link resolveHostPluginVersions} and runs {@link checkPluginPeers} for every plugin before any
 * entry is loaded, so a plugin whose declared peer ranges are incompatible with the bundled host
 * fails the build with `DOCAF_PLUGIN_PEER_MISMATCH`. Any error diagnostic aborts before loading.
 * Each remaining entry is imported with the configured (or default) loader and set up into a
 * {@link DocsPluginRegistry}; load and setup failures are collected as diagnostics and also abort
 * the build. On success it returns the catalog from {@link buildPluginsCatalog}, the resolved
 * packages, the catalog path, and the generator registrations gathered from every loaded plugin
 * (see {@link setupPluginModule}).
 * @function buildDocsPluginHost
 * @param {DocsPluginHostOptions} options - The project root, explicit allowlist, settings, snapshot and catalog paths, optional loader, and optional docaf package root used for peer checks.
 * @returns {Promise<DocsPluginHostResult | undefined>} The assembled plugin host result including its `generators` registrations, or `undefined` when no plugins are allowlisted.
 * @throws {DocsBuildError} When resolution, peer checks, loading, or setup produce error diagnostics.
 * @memberOf module:docaf
 */
export async function buildDocsPluginHost(
  options: DocsPluginHostOptions
): Promise<DocsPluginHostResult | undefined> {
  if (!options.allowlist.length) return undefined;

  const packages: DocsPluginPackage[] = [];
  const diagnostics: DocsDiagnostic[] = [];
  for (const spec of options.allowlist) {
    try {
      packages.push(
        resolveDocsPluginPackage(
          options.root,
          spec,
          options.docafPackageRoot ? [options.docafPackageRoot] : []
        )
      );
    } catch (error) {
      if (error instanceof DocsBuildError) diagnostics.push(...error.diagnostics);
      else {
        diagnostics.push({
          severity: "error",
          code: "DOCAF_PLUGIN_RESOLVE_FAILED",
          message: `Failed to resolve plugin "${spec}": ${
            error instanceof Error ? error.message : String(error)
          }`,
        });
      }
    }
  }
  const seenIds = new Map<string, string>();
  for (const plugin of packages) {
    const id = plugin.manifest.id;
    const previous = seenIds.get(id);
    if (previous) {
      diagnostics.push({
        severity: "error",
        code: "DOCAF_PLUGIN_DUPLICATE_ID",
        message: `Plugin id "${id}" is declared by both "${previous}" and "${plugin.spec}"; each plugin id may be allowed only once.`,
      });
    } else {
      seenIds.set(id, plugin.spec);
    }
  }
  if (options.docafPackageRoot) {
    const hostVersions = resolveHostPluginVersions(options.docafPackageRoot);
    for (const plugin of packages) {
      diagnostics.push(...checkPluginPeers(plugin, hostVersions));
    }
  }
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw hostErrors(diagnostics);
  }

  const registry = new DocsPluginRegistry();
  const loader = options.loader ?? defaultLoader;
  const generators: DocsGeneratorRegistration[] = [];
  for (const plugin of packages) {
    let module: DocsPluginModule;
    try {
      module = await loader(plugin.entryPath);
    } catch (error) {
      diagnostics.push(loadFailure(plugin, error));
      continue;
    }
    try {
      generators.push(
        ...(await setupPluginModule(module, registry, plugin, options.settings))
      );
    } catch (error) {
      if (error instanceof DocsBuildError) diagnostics.push(...error.diagnostics);
      else diagnostics.push(setupFailure(plugin, error));
    }
  }
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw hostErrors(diagnostics);
  }

  return {
    catalog: buildPluginsCatalog(packages, registry, options.settings),
    plugins: packages,
    catalogPath: options.catalogPath,
    generators,
  };
}
