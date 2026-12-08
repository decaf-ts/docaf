import path from "node:path";
import { Command } from "commander";
import { Logging } from "@decaf-ts/logging";
import { DocsBuildError } from "../generator/diagnostics";
import { resolveDocafPackageRoot } from "../package-root";
import { mergePluginAllowlist } from "../plugins/defaults";
import { resolveDocsPluginPackage } from "../plugins/resolver";
import { scaffoldPlugin } from "../plugins/scaffold";
import { readProjectPluginAllowlist } from "./config";

const log = Logging.for("decaf docs");

interface PluginCreateOptions {
  dir?: string;
  packageName?: string;
  title?: string;
  capabilities?: string[];
  allowlist?: boolean;
  force?: boolean;
}

interface PluginListOptions {
  plugin?: string[];
  json?: boolean;
}

interface ResolvedPluginRow {
  spec: string;
  id: string;
  packageName: string;
  version: string;
  apiVersion: number;
  capabilities: string[];
  entry: string;
}

function reportError(error: unknown): void {
  if (error instanceof DocsBuildError) {
    log.error("decaf docs plugin failed:");
    for (const diagnostic of error.diagnostics) {
      log.error(`  [${diagnostic.code}] ${diagnostic.message}`);
    }
    return;
  }
  log.error(
    `decaf docs plugin failed: ${
      error instanceof Error ? error.message : String(error)
    }`,
    error instanceof Error ? error : undefined
  );
}

async function guard(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    reportError(error);
    process.exitCode = 1;
  }
}

function collect(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

function pluginRow(
  root: string,
  spec: string,
  extraRoots: readonly string[] = []
): ResolvedPluginRow {
  const resolved = resolveDocsPluginPackage(root, spec, extraRoots);
  return {
    spec,
    id: resolved.manifest.id,
    packageName: resolved.packageName,
    version: resolved.packageVersion,
    apiVersion: resolved.manifest.apiVersion,
    capabilities: resolved.manifest.capabilities,
    entry: resolved.entryRelativePath,
  };
}

function relativeFromRoot(root: string, target: string): string {
  const relative = path.relative(root, target);
  return relative.length ? relative : ".";
}

/**
 * @description Creates the `plugin create` subcommand of `decaf docs`.
 * @summary Scaffolds an installable docaf plugin package (manifest, entry, theme,
 * locale, page, panel, and generator example) with peer dependencies aligned to the
 * running docaf host. Optionally adds the package to the project `docaf.plugins`
 * allowlist. Printing is limited to next-step guidance; it never installs or builds.
 * @function createPluginCreateCommand
 * @returns {Command} The configured `plugin create` command.
 * @memberOf module:docaf.cli
 */
export function createPluginCreateCommand(): Command {
  return new Command("create")
    .description("Scaffold an installable docaf plugin package")
    .argument("<id>", "Plugin id (lowercase slug, for example acme-panel)")
    .option("--dir <path>", "Target directory (default: ./plugins/<id>)")
    .option(
      "--package-name <name>",
      "npm package name (default: docaf-plugin-<id>)"
    )
    .option("--title <title>", "Human-readable plugin title")
    .option(
      "--capabilities <names...>",
      "Manifest capabilities (default: panels pages theme i18n generator docs)"
    )
    .option(
      "--allowlist",
      'Add the package to package.json "docaf.plugins"',
      false
    )
    .option("--force", "Overwrite a non-empty target directory", false)
    .action(async function (id: string, options: PluginCreateOptions) {
      await guard(async () => {
        const root = process.cwd();
        let docafPackageRoot: string | undefined;
        try {
          docafPackageRoot = resolveDocafPackageRoot(root);
        } catch {
          docafPackageRoot = undefined;
        }
        const result = scaffoldPlugin({
          root,
          id,
          name: options.packageName,
          directory: options.dir,
          title: options.title,
          capabilities: options.capabilities,
          allowlist: options.allowlist,
          force: options.force,
          docafPackageRoot,
        });
        const directory = relativeFromRoot(root, result.directory);
        log.info(
          `created plugin "${result.pluginId}" (${result.packageName}) in ${directory} — ${result.files.length} file(s)`
        );
        log.info("next steps:");
        log.info(`  1. install: npm install ./${directory}`);
        log.info(
          `  2. allowlist: add "${result.packageName}" to package.json "docaf.plugins" or pass --plugin ${result.packageName}`
        );
        log.info(
          `  3. build: docaf build ... (the panel appears in docs.header and the page at #/plugins/${result.pluginId})`
        );
        log.info(
          `  disable: remove "${result.packageName}" from the allowlist and rebuild`
        );
        if (result.allowlisted) {
          log.info(
            `allowlist updated: package.json "docaf.plugins" now includes "${result.packageName}" (install it before building)`
          );
        }
      });
    });
}

/**
 * @description Creates the `plugin list` subcommand of `decaf docs`.
 * @summary Prints the explicit plugin allowlist (project `docaf.plugins` plus any
 * repeatable `--plugin` entries) with each allowlisted package's resolved id, name,
 * version, API version, capabilities, and entry. It only resolves explicitly listed
 * entries: it never scans `node_modules`, never loads a plugin entry, and never writes
 * a catalog or enables anything.
 * @function createPluginListCommand
 * @returns {Command} The configured `plugin list` command.
 * @memberOf module:docaf.cli
 */
export function createPluginListCommand(): Command {
  return new Command("list")
    .description(
      "Print the explicit plugin allowlist with resolved versions (does not enable plugins)"
    )
    .option(
      "--plugin <spec>",
      "Additional allowlist entry to include: npm package spec or path (repeatable)",
      collect,
      []
    )
    .option("--json", "Print machine-readable JSON", false)
    .action(async function (options: PluginListOptions) {
      await guard(async () => {
        const root = process.cwd();
        let docafPackageRoot: string | undefined;
        try {
          docafPackageRoot = resolveDocafPackageRoot(root);
        } catch {
          docafPackageRoot = undefined;
        }
        const extraRoots = docafPackageRoot ? [docafPackageRoot] : [];
        const allowlist = mergePluginAllowlist(
          readProjectPluginAllowlist(root),
          options.plugin ?? []
        );
        if (!allowlist.length) {
          log.info(
            'No plugins allowlisted. All default plugins are disabled; add entries to package.json "docaf.plugins" or pass --plugin <spec>.'
          );
          return;
        }
        const rows: ResolvedPluginRow[] = [];
        const failures: string[] = [];
        for (const spec of allowlist) {
          try {
            rows.push(pluginRow(root, spec, extraRoots));
          } catch (error) {
            if (error instanceof DocsBuildError) {
              failures.push(
                ...error.diagnostics.map(
                  (diagnostic) =>
                    `[${diagnostic.code}] ${spec}: ${diagnostic.message}`
                )
              );
            } else {
              failures.push(
                `${spec}: ${error instanceof Error ? error.message : String(error)}`
              );
            }
          }
        }
        if (options.json) {
          process.stdout.write(
            `${JSON.stringify({ plugins: rows, errors: failures }, null, 2)}\n`
          );
        } else {
          log.info(
            `plugin allowlist (${rows.length} resolved, explicit; listing enables nothing):`
          );
          for (const row of rows) {
            log.info(
              `- ${row.id}@${row.version} (${row.spec}) apiVersion ${row.apiVersion}; entry ${row.entry}; capabilities: ${
                row.capabilities.join(", ") || "none"
              }`
            );
          }
        }
        if (failures.length) {
          for (const failure of failures) log.error(`  ${failure}`);
          process.exitCode = 1;
        }
      });
    });
}

/**
 * @description Builds the `plugin` command group for `decaf docs`.
 * @summary Assembles `plugin create` and `plugin list` so a project can scaffold a
 * docaf plugin package and inspect its explicit allowlist without enabling anything.
 * @function createPluginCommand
 * @returns {Command} The `plugin` command group with its subcommands attached.
 * @memberOf module:docaf.cli
 */
export function createPluginCommand(): Command {
  const plugin = new Command("plugin").description(
    "Create and inspect installable docaf plugin packages"
  );
  plugin.addCommand(createPluginCreateCommand());
  plugin.addCommand(createPluginListCommand());
  return plugin;
}
