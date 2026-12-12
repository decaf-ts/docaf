import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { DocsBuildError } from "../generator/diagnostics";
import { resolveDocafPackageRoot } from "../package-root";
import { mergePluginAllowlist } from "../plugins/defaults";
import { stableHash, stableStringify } from "../snapshot/canonical";
import { resolveTutorialDefinitions } from "./tutorials";
import type {
  DocsCliOptions,
  ResolvedDocsConfig,
  ResolvedDocsTarget,
} from "./types";

/**
 * @description Renderer flavours the docs pipeline can build targets for.
 * @summary Used to validate renderer selections and target configurations; this release ships
 * only the "angular" renderer.
 * @constant {readonly string[]} SUPPORTED_RENDERERS
 * @readonly
 * @memberOf module:docaf.cli
 */
export const SUPPORTED_RENDERERS: readonly string[] = ["angular"];

/**
 * @description Component extractor frameworks supported by the docs generator.
 * @summary Used to validate `--extractors`; this release ships only the "angular" extractor.
 * @constant {readonly string[]} SUPPORTED_COMPONENT_EXTRACTORS
 * @readonly
 * @memberOf module:docaf.cli
 */
export const SUPPORTED_COMPONENT_EXTRACTORS: readonly string[] = ["angular"];

/**
 * @description Docs plugin names accepted by `--plugins`.
 * @summary Validated for TDS compatibility. The current release always runs the built-in
 * BetterDocs plugin set in a fixed order, so a configured list only triggers a compatibility
 * warning.
 * @constant {readonly string[]} SUPPORTED_PLUGINS
 * @readonly
 * @memberOf module:docaf.cli
 */
export const SUPPORTED_PLUGINS: readonly string[] = [
  "typescript",
  "category",
  "component",
  "import-types",
  "load",
];

/**
 * @description Default renderer target applied when no target flags are given.
 * @summary Builds the angular renderer into ./dist/docs-angular using hash routing and a
 * relative base href, so `decaf docs build` works with no arguments or config file.
 * @constant DEFAULT_TARGET_CONFIG
 * @readonly
 * @property {string} renderer Renderer flavour of the default target ("angular").
 * @property {string} output Output directory of the default target ("./dist/docs-angular").
 * @property {"hash"} routing Routing strategy of the default target ("hash").
 * @property {string} baseHref Base href of the default target ("./", file-protocol safe).
 * @property {"production" | "development"} configuration Angular build configuration ("production").
 * @memberOf module:docaf.cli
 */
export const DEFAULT_TARGET_CONFIG = {
  renderer: "angular",
  output: "./dist/docs-angular",
  routing: "hash",
  baseHref: "./",
  configuration: "production",
} as const;

function configError(code: string, message: string): DocsBuildError {
  return new DocsBuildError([
    { severity: "error" as const, code, message },
  ]);
}

function asList(value: string | string[] | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  const entries = Array.isArray(value) ? value : [value];
  return entries
    .flatMap((entry) => entry.split(/[,\s]+/))
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function asPluginList(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  const entries = Array.isArray(value) ? value : [value];
  return entries.map((entry) => entry.trim()).filter(Boolean);
}

function assertNonEmpty(
  value: string | undefined,
  code: string,
  message: string
): string | undefined {
  if (value === undefined) return undefined;
  if (!value.trim()) throw configError(code, message);
  return value;
}

function resolveHttpsUrl(
  value: string | undefined,
  code: string,
  label: string
): string | undefined {
  const trimmed = assertNonEmpty(value, code, `${label} must be a non-empty https URL.`);
  if (trimmed === undefined) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw configError(code, `${label} must be a valid https URL.`);
  }
  if (url.protocol !== "https:") {
    throw configError(code, `${label} must use https.`);
  }
  return trimmed.replace(/\/$/, "");
}

function resolveOrigins(
  values: string | string[] | undefined,
  code: string
): string[] {
  const entries = asList(values) ?? [];
  const origins = new Set<string>();
  for (const entry of entries) {
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      throw configError(code, `Storybook origin "${entry}" must be a valid https origin.`);
    }
    if (url.protocol !== "https:") {
      throw configError(code, `Storybook origin "${entry}" must use https.`);
    }
    origins.add(url.origin);
  }
  return [...origins].sort();
}

/**
 * @description Resolves the Storybook story-id map used to replace derived story ids with the ids
 * Storybook actually emits.
 * @summary Reads an explicit path (resolved relative to `root`) or auto-discovers
 * `<root>/.storybook/story-id-map.json`. Each entry maps a `"file#Export"` key to a story id and may
 * be either the id string or an object carrying an `id` field; blank ids are dropped. A
 * present-but-missing explicit file, malformed JSON, or a non-object payload raises a
 * `DOCAF_CONFIG_STORYBOOK` error, while a missing auto-discovered file is silently ignored.
 * @function resolveStorybookIdMap
 * @param {string} root Directory the relative map path and default discovery resolve against.
 * @param {string} [value] Explicit map path from `--storybook-id-map`, when provided.
 * @returns {{ path: string; ids: Record<string, string> } | undefined} The resolved file path and
 * trimmed `"file#Export"` to id entries, or `undefined` when no map applies.
 * @throws {DocsBuildError} When the explicit file is missing, is not valid JSON, or is not a
 * key/value object.
 * @memberOf module:docaf.cli
 */
function resolveStorybookIdMap(
  root: string,
  value: string | undefined
): { path: string; ids: Record<string, string> } | undefined {
  const explicit = value ? path.resolve(root, value) : undefined;
  const file = explicit ?? path.join(root, ".storybook", "story-id-map.json");
  if (!fs.existsSync(file)) {
    if (explicit) {
      throw configError(
        "DOCAF_CONFIG_STORYBOOK",
        `Storybook id map "${file}" does not exist.`
      );
    }
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw configError(
      "DOCAF_CONFIG_STORYBOOK",
      `--storybook-id-map "${file}" is not valid JSON: ${
        (error as Error).message
      }`
    );
  }
  const source =
    parsed && typeof parsed === "object" && "map" in parsed
      ? (parsed as { map: unknown }).map
      : parsed;
  if (!source || typeof source !== "object") {
    throw configError(
      "DOCAF_CONFIG_STORYBOOK",
      `--storybook-id-map "${file}" must map "file#Export" keys to Storybook ids.`
    );
  }
  const ids: Record<string, string> = {};
  for (const [key, entry] of Object.entries(
    source as Record<string, unknown>
  )) {
    const id =
      typeof entry === "string"
        ? entry
        : entry &&
          typeof entry === "object" &&
          typeof (entry as { id?: unknown }).id === "string"
        ? (entry as { id: string }).id
        : undefined;
    if (id && id.trim().length) ids[key] = id.trim();
  }
  return { path: file, ids };
}

function resolveNavLinks(
  values: string | string[] | undefined
): Array<{ label: string; url: string }> {
  const entries = asList(values) ?? [];
  const links: Array<{ label: string; url: string }> = [];
  for (const entry of entries) {
    const separator = entry.indexOf("=");
    if (separator <= 0) {
      throw configError(
        "DOCAF_CONFIG_CUSTOMIZATION",
        `Navigation link "${entry}" must be in "label=url" form.`
      );
    }
    const label = entry.slice(0, separator).trim();
    const url = entry.slice(separator + 1).trim();
    if (!label || !url) {
      throw configError(
        "DOCAF_CONFIG_CUSTOMIZATION",
        `Navigation link "${entry}" must be in "label=url" form.`
      );
    }
    links.push({ label, url });
  }
  links.sort((a, b) => a.label.localeCompare(b.label));
  return links;
}

function readPackageManifest(
  directory: string
): { name?: string; version?: string } {
  try {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(directory, "package.json"), "utf8")
    ) as { name?: string; version?: string };
    return manifest;
  } catch {
    return {};
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * @description Reads the explicit docaf plugin allowlist from a project's `package.json`.
 * @summary Parses `<root>/package.json` and returns the trimmed entries of its `docaf.plugins`
 * array, in declaration order. A missing or unreadable manifest, a non-object `docaf` section, or
 * an absent `plugins` key yields an empty list. A `plugins` value that is not an array, or an entry
 * that is not a non-empty string, throws a `DocsBuildError` (`DOCAF_PLUGIN_PROJECT_LIST_INVALID`).
 * docaf never scans `node_modules`, so only the returned, explicitly listed specs are considered.
 * @function readProjectPluginAllowlist
 * @param {string} root - Project root containing the `package.json` to read.
 * @returns {string[]} The trimmed allowlist entries; empty when the project declares none.
 * @throws {DocsBuildError} When `docaf.plugins` is not an array or an entry is not a non-empty string.
 * @memberOf module:docaf.cli
 */
export function readProjectPluginAllowlist(root: string): string[] {
  let manifest: unknown;
  try {
    manifest = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8")
    );
  } catch {
    return [];
  }
  if (!isPlainObject(manifest)) return [];
  const docaf = manifest.docaf;
  if (!isPlainObject(docaf) || typeof docaf.plugins === "undefined") return [];
  if (!Array.isArray(docaf.plugins)) {
    throw configError(
      "DOCAF_PLUGIN_PROJECT_LIST_INVALID",
      'Project plugin allowlist must be an array in package.json "docaf.plugins".'
    );
  }
  return docaf.plugins.map((entry, index) => {
    if (typeof entry !== "string" || !entry.trim().length) {
      throw configError(
        "DOCAF_PLUGIN_PROJECT_LIST_INVALID",
        `Project plugin allowlist entry docaf.plugins[${index}] must be a non-empty string.`
      );
    }
    return entry.trim();
  });
}

function parsePluginSettings(
  value: string | Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  if (typeof value === "undefined") return undefined;
  let parsed: unknown = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value);
    } catch (error) {
      throw configError(
        "DOCAF_PLUGIN_CONFIG_INVALID",
        `--plugin-config is not valid JSON: ${
          error instanceof Error ? error.message : String(error)
        }`
      );
    }
  }
  if (!isPlainObject(parsed)) {
    throw configError(
      "DOCAF_PLUGIN_CONFIG_INVALID",
      "--plugin-config must be a JSON object."
    );
  }
  return parsed;
}

function inferProject(
  root: string,
  name: string | undefined,
  version: string | undefined
): { name: string; version: string } {
  const manifest = readPackageManifest(root);
  return {
    name: name ?? manifest.name ?? path.basename(root) ?? "Documentation",
    version:
      !version || version === "auto"
        ? manifest.version ?? "0.0.0"
        : version,
  };
}

function resolveTarget(
  options: DocsCliOptions,
  root: string
): ResolvedDocsTarget {
  const renderer = assertNonEmpty(
    options.renderer,
    "DOCAF_CONFIG_TARGET_INVALID",
    "--renderer must be a non-empty string."
  ) ?? DEFAULT_TARGET_CONFIG.renderer;
  if (!SUPPORTED_RENDERERS.includes(renderer)) {
    throw configError(
      "DOCAF_RENDERER_UNSUPPORTED",
      `Unsupported docs renderer "${renderer}". Supported renderers: ${SUPPORTED_RENDERERS.join(
        ", "
      )}.`
    );
  }
  const output = assertNonEmpty(
    options.output,
    "DOCAF_CONFIG_TARGET_INVALID",
    "--output must be a non-empty directory path."
  ) ?? DEFAULT_TARGET_CONFIG.output;
  if (options.routing !== undefined && options.routing !== "hash") {
    throw configError(
      "DOCAF_CONFIG_TARGET_INVALID",
      '--routing only supports "hash" in this release.'
    );
  }
  if (
    options.configuration !== undefined &&
    options.configuration !== "production" &&
    options.configuration !== "development"
  ) {
    throw configError(
      "DOCAF_CONFIG_TARGET_INVALID",
      '--configuration must be "production" or "development".'
    );
  }
  const baseHref = assertNonEmpty(
    options.baseHref,
    "DOCAF_CONFIG_TARGET_INVALID",
    "--base-href must be a non-empty string."
  ) ?? DEFAULT_TARGET_CONFIG.baseHref;
  return {
    renderer,
    output: path.resolve(root, output),
    routing: "hash",
    baseHref,
    configuration: options.configuration ?? DEFAULT_TARGET_CONFIG.configuration,
  };
}

/**
 * @description Resolves the docs configuration from CLI arguments only.
 * @summary Applies every documented default (root from `--cwd` or `process.cwd()`, tsconfig,
 * include/exclude globs, snapshot storage, and the {@link DEFAULT_TARGET_CONFIG} target),
 * validates the renderer/extractor/plugin selections, and reports accepted-but-unapplied
 * settings (plugins, layouts, theme) as warnings. The CLI never reads, imports, or discovers a
 * `decafdocs.config.*` file: omitted arguments fall back to the documented defaults so
 * `decaf docs build` works in a project that only has a `src` directory and a
 * `tsconfig.json`.
 * @function resolveDocsConfig
 * @param {DocsCliOptions} [options={}] - The CLI arguments to resolve; every field is optional.
 * @returns {ResolvedDocsConfig} The fully resolved configuration for one docs run.
 * @throws {DocsBuildError} When an argument is invalid, a renderer/extractor/plugin is
 * unsupported, the tsconfig is missing, or no include pattern is given.
 * @example
 * ```ts
 * const config = resolveDocsConfig({ cwd: process.cwd() });
 * ```
 * @memberOf module:docaf.cli
 */
export function resolveDocsConfig(
  options: DocsCliOptions = {}
): ResolvedDocsConfig {
  const root = path.resolve(options.cwd ?? process.cwd());
  const warnings: string[] = [];

  const plugins = asList(options.plugins);
  if (plugins) {
    const unknown = plugins.filter(
      (plugin) => !SUPPORTED_PLUGINS.includes(plugin)
    );
    if (unknown.length) {
      throw configError(
        "DOCAF_PLUGIN_UNSUPPORTED",
        `Unsupported docs plugin(s): ${unknown.join(
          ", "
        )}. Supported plugins: ${SUPPORTED_PLUGINS.join(", ")}.`
      );
    }
    warnings.push(
      "--plugins is accepted for TDS §14 compatibility; this release always runs the built-in BetterDocs plugin set in a fixed order."
    );
  }

  const extractors = asList(options.extractors) ?? ["angular"];
  const unsupportedExtractors = extractors.filter(
    (extractor) => !SUPPORTED_COMPONENT_EXTRACTORS.includes(extractor)
  );
  if (unsupportedExtractors.length) {
    throw configError(
      "DOCAF_COMPONENT_EXTRACTOR_UNSUPPORTED",
      `Unsupported component extractor(s): ${unsupportedExtractors.join(
        ", "
      )}. This release ships only the angular extractor; add a ComponentExtractor and register it before enabling another framework.`
    );
  }

  if (options.layouts !== undefined) {
    warnings.push(
      "--layout is accepted for TDS §14 compatibility; semantic layouts are resolved from the published snapshot by the target."
    );
  }
  if (options.theme !== undefined) {
    warnings.push(
      "--theme is accepted for TDS §14 compatibility; the Angular target ships the docs stylesheet."
    );
  }

  const storybookUrl = resolveHttpsUrl(
    options.storybookUrl,
    "DOCAF_CONFIG_STORYBOOK",
    "--storybook-url"
  );
  const storybookOrigins = resolveOrigins(
    options.storybookAllow,
    "DOCAF_CONFIG_STORYBOOK"
  );
  if (storybookUrl) {
    const baseOrigin = new URL(storybookUrl).origin;
    if (!storybookOrigins.includes(baseOrigin))
      storybookOrigins.push(baseOrigin);
    storybookOrigins.sort();
  }
  const storybookIdMap = resolveStorybookIdMap(root, options.storybookIdMap);
  const storybookBasePath = assertNonEmpty(
    options.storybookBasePath,
    "DOCAF_CONFIG_STORYBOOK",
    "--storybook-base-path must be a non-empty path or URL."
  );
  if (
    storybookBasePath &&
    /^[a-z]+:/i.test(storybookBasePath) &&
    !/^https:\/\//i.test(storybookBasePath)
  ) {
    throw configError(
      "DOCAF_CONFIG_STORYBOOK",
      `--storybook-base-path URL "${storybookBasePath}" must use https.`
    );
  }

  const customization = {
    logo: assertNonEmpty(
      options.logo,
      "DOCAF_CONFIG_CUSTOMIZATION",
      "--logo must be a non-empty path or URL."
    ),
    title: assertNonEmpty(
      options.title,
      "DOCAF_CONFIG_CUSTOMIZATION",
      "--title must be a non-empty string."
    ),
    navLinks: resolveNavLinks(options.navLinks),
    trackingCode: options.trackingCode,
    staticFiles: asList(options.staticFiles) ?? [],
    css: asList(options.css) ?? [],
  };

  for (const entry of customization.css) {
    if (/^https?:\/\//i.test(entry)) {
      if (!/^https:\/\//i.test(entry)) {
        throw configError(
          "DOCAF_CONFIG_CUSTOMIZATION",
          `--css URL "${entry}" must use https.`
        );
      }
      continue;
    }
    const candidate = path.resolve(root, entry);
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
      throw configError(
        "DOCAF_CONFIG_CUSTOMIZATION",
        `--css file "${entry}" does not exist.`
      );
    }
  }

  const tsconfigPath = path.resolve(
    root,
    options.tsconfig ?? "./tsconfig.json"
  );
  if (!fs.existsSync(tsconfigPath)) {
    throw configError(
      "DOCAF_CONFIG_TSCONFIG_MISSING",
      `Docs source tsconfig not found at ${tsconfigPath}. Point --tsconfig at an existing tsconfig.json.`
    );
  }

  const include = asList(options.include) ?? ["src/**/*.ts"];
  const exclude = asList(options.exclude) ?? [
    "**/*.spec.ts",
    "**/*.test.ts",
    "**/*.d.ts",
  ];

  if (!include.length) {
    throw configError(
      "DOCAF_CONFIG_SOURCE",
      "--include must contain at least one glob pattern."
    );
  }

  const snapshotDirectory = path.resolve(
    root,
    options.snapshotDirectory ?? "./.decaf-docs"
  );
  const snapshotFile = assertNonEmpty(
    options.snapshotFile,
    "DOCAF_CONFIG_SNAPSHOT_UNSUPPORTED",
    "--snapshot-file must be a non-empty file name."
  ) ?? "snapshot.json";
  const tutorials = resolveTutorialDefinitions(options.tutorials, root);

  const projectPlugins = readProjectPluginAllowlist(root);
  const cliPlugins = asPluginList(options.plugin);
  const allowlist = mergePluginAllowlist(projectPlugins, cliPlugins);
  const pluginSettings = parsePluginSettings(options.pluginConfig);
  if (pluginSettings && !allowlist.length) {
    warnings.push("--plugin-config was provided without any --plugin entries or docaf.plugins list; it has no effect.");
  }
  const pluginsPath = path.join(snapshotDirectory, "plugins.json");

  return {
    root,
    packageRoot: resolveDocafPackageRoot(root),
    project: inferProject(
      root,
      options.projectName,
      options.projectVersion
    ),
    source: {
      tsconfigPath,
      include,
      exclude,
    },
    publisher: {
      includePrivate: options.includePrivate ?? false,
    },
    tutorials,
    storybook: {
      url: storybookUrl,
      origins: storybookOrigins,
      ...(storybookBasePath ? { basePath: storybookBasePath } : {}),
      ...(storybookIdMap
        ? { idMapPath: storybookIdMap.path, idMap: storybookIdMap.ids }
        : {}),
    },
    customization,
    storage: {
      snapshotDirectory,
      snapshotPath: path.join(snapshotDirectory, snapshotFile),
      manifestPath: path.join(snapshotDirectory, "build-cache.json"),
      pluginsPath,
    },
    ...(allowlist.length
      ? {
          plugins: {
            allowlist,
            ...(pluginSettings ? { settings: pluginSettings } : {}),
            catalogPath: pluginsPath,
          },
        }
      : {}),
    targets: [resolveTarget(options, root)],
    warnings,
  };
}

/**
 * @description Reads a tsconfig.json and returns its compiler options.
 * @summary Parses the tsconfig at the given path, converts its `compilerOptions` JSON into
 * TypeScript compiler options relative to the tsconfig's directory, forces `noEmit`, and
 * surfaces parse/conversion errors as DocsBuildError diagnostics.
 * @function loadCompilerOptions
 * @param {string} tsconfigPath - Path to the tsconfig file to load.
 * @returns {ts.CompilerOptions} The converted compiler options with `noEmit` enabled.
 * @throws {DocsBuildError} When the tsconfig cannot be read or its compiler options are invalid.
 * @memberOf module:docaf.cli
 */
export function loadCompilerOptions(
  tsconfigPath: string
): ts.CompilerOptions {
  const read = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
  if (read.error) {
    throw configError(
      "DOCAF_CONFIG_TSCONFIG_INVALID",
      `Cannot read ${tsconfigPath}: ${ts.flattenDiagnosticMessageText(
        read.error.messageText,
        "\n"
      )}`
    );
  }
  const converted = ts.convertCompilerOptionsFromJson(
    (read.config as { compilerOptions?: Record<string, unknown> })
      .compilerOptions ?? {},
    path.dirname(tsconfigPath),
    tsconfigPath
  );
  if (converted.errors.length) {
    throw new DocsBuildError(
      converted.errors.map((diagnostic) => ({
        severity: "error" as const,
        code: `DOCAF_CONFIG_TSCONFIG_${diagnostic.code}`,
        message: ts.flattenDiagnosticMessageText(
          diagnostic.messageText,
          "\n"
        ),
      }))
    );
  }
  return { ...converted.options, noEmit: true };
}

/**
 * @description Computes a stable hash fingerprint of the resolved docs configuration.
 * @summary Hashes the canonical form of the project metadata, source settings (tsconfig path,
 * include/exclude globs), publisher flags, per-target renderer/routing/configuration, and base
 * href. The value is stored in the build cache manifest and compared on later runs to decide
 * whether a previously written snapshot can be reused.
 * @function configFingerprint
 * @param {ResolvedDocsConfig} config - The resolved configuration to fingerprint.
 * @returns {string} Deterministic hash of the cache-relevant configuration subset.
 * @memberOf module:docaf.cli
 */
export function configFingerprint(config: ResolvedDocsConfig): string {
  return stableHash(
    stableStringify({
      project: config.project,
      source: {
        tsconfig: config.source.tsconfigPath,
        include: config.source.include,
        exclude: config.source.exclude,
      },
      publisher: config.publisher,
      tutorials: config.tutorials,
      storybook: config.storybook,
      customization: config.customization,
      plugins: config.plugins
        ? {
            allowlist: config.plugins.allowlist,
            settings: config.plugins.settings,
          }
        : undefined,
      targets: config.targets.map((target) => ({
        renderer: target.renderer,
        routing: target.routing,
        configuration: target.configuration,
        baseHref: target.baseHref,
      })),
    })
  );
}
