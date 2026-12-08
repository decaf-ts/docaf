import fs from "node:fs";
import path from "node:path";
import {
  configFingerprint,
  resolveDocsConfig,
} from "../../src/cli/config";
import type { DocsCliOptions } from "../../src/cli/types";
import {
  cleanupTempDirs,
  makeTempDir,
  writeFile,
} from "../support/harness";

// D6 made the two generator plugins default-on; every resolved allowlist
// starts with these in declaration order unless a `!` entry removes them.
const DEFAULT_PLUGINS = [
  "@decaf-ts/docaf-plugin-component",
  "@decaf-ts/docaf-plugin-storybook",
];
const DISABLE_DEFAULTS = DEFAULT_PLUGINS.map((entry) => `!${entry}`);

const TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      experimentalDecorators: true,
    },
    include: ["src/**/*.ts"],
  },
  null,
  2
);

interface DiagnosticShape {
  code: string;
  message: string;
}

function codesOf(error: unknown): string[] {
  return (
    (error as { diagnostics?: DiagnosticShape[] }).diagnostics ?? []
  ).map((entry) => entry.code);
}

function expectConfigFailure(
  options: DocsCliOptions,
  code: string
): string {
  try {
    resolveDocsConfig(options);
  } catch (error) {
    expect(codesOf(error)).toContain(code);
    return ((error as { diagnostics?: DiagnosticShape[] }).diagnostics ?? [])
      .map((entry) => entry.message)
      .join("\n");
  }
  throw new Error(`expected config resolution to fail with ${code}`);
}

function project(
  prefix: string,
  manifest: Record<string, unknown> = {
    name: "fixture-package",
    version: "1.0.0",
  }
): string {
  const root = makeTempDir(prefix);
  writeFile(root, "tsconfig.json", TSCONFIG);
  writeFile(root, "package.json", JSON.stringify(manifest, null, 2));
  return root;
}

function withPlugins(root: string, plugins: unknown): void {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, "package.json"), "utf8")
  );
  manifest.docaf = { ...(manifest.docaf ?? {}), plugins };
  writeFile(root, "package.json", JSON.stringify(manifest, null, 2));
}

afterAll(() => cleanupTempDirs());

describe("project-level docaf.plugins allowlist", () => {
  it("reads package.json -> docaf.plugins into the resolved allowlist", () => {
    const root = project("docaf-plugins-config-project-");
    withPlugins(root, ["@scope/one", "./plugins/two"]);

    const config = resolveDocsConfig({ cwd: root });

    expect(config.plugins).toEqual({
      allowlist: [...DEFAULT_PLUGINS, "@scope/one", "./plugins/two"],
      catalogPath: path.join(root, ".decaf-docs", "plugins.json"),
    });
    expect(config.storage.pluginsPath).toBe(
      path.join(root, ".decaf-docs", "plugins.json")
    );
  });

  it("rejects a non-array docaf.plugins value", () => {
    const root = project("docaf-plugins-config-not-array-");
    withPlugins(root, "@scope/one");

    expectConfigFailure(
      { cwd: root },
      "DOCAF_PLUGIN_PROJECT_LIST_INVALID"
    );
  });

  it("rejects non-string or empty project allowlist entries", () => {
    const root = project("docaf-plugins-config-bad-entry-");
    withPlugins(root, ["@scope/one", "  "]);

    expectConfigFailure(
      { cwd: root },
      "DOCAF_PLUGIN_PROJECT_LIST_INVALID"
    );
  });
});

describe("CLI --plugin allowlist resolution", () => {
  it("extends the project list in order", () => {
    const root = project("docaf-plugins-config-extend-");
    withPlugins(root, ["@scope/one", "./plugins/two"]);

    const config = resolveDocsConfig({
      cwd: root,
      plugin: ["./plugins/three"],
    });

    expect(config.plugins?.allowlist).toEqual([
      ...DEFAULT_PLUGINS,
      "@scope/one",
      "./plugins/two",
      "./plugins/three",
    ]);
  });

  it("accepts a repeatable single string and de-duplicates specs", () => {
    const root = project("docaf-plugins-config-dedupe-");
    withPlugins(root, ["@scope/one", "@scope/two"]);

    const config = resolveDocsConfig({
      cwd: root,
      plugin: ["@scope/two", "@scope/two", "@scope/three", "@scope/three"],
    });

    expect(config.plugins?.allowlist).toEqual([
      ...DEFAULT_PLUGINS,
      "@scope/one",
      "@scope/two",
      "@scope/three",
    ]);

    const single = resolveDocsConfig({
      cwd: root,
      plugin: "@scope/three",
    });
    expect(single.plugins?.allowlist).toEqual([
      ...DEFAULT_PLUGINS,
      "@scope/one",
      "@scope/two",
      "@scope/three",
    ]);
  });

  it("omits plugin config only when the defaults and every entry are disabled", () => {
    const root = project("docaf-plugins-config-none-");

    const config = resolveDocsConfig({ cwd: root, plugin: DISABLE_DEFAULTS });

    expect(config.plugins).toBeUndefined();
    expect(config.storage.pluginsPath).toBe(
      path.join(root, ".decaf-docs", "plugins.json")
    );
  });

  it("applies the default generator allowlist when nothing is configured", () => {
    const root = project("docaf-plugins-config-defaults-");

    const config = resolveDocsConfig({ cwd: root });

    expect(config.plugins).toEqual({
      allowlist: [...DEFAULT_PLUGINS],
      catalogPath: path.join(root, ".decaf-docs", "plugins.json"),
    });
    expect(config.storage.pluginsPath).toBe(
      path.join(root, ".decaf-docs", "plugins.json")
    );
  });

  it("removes a single default plugin with a leading ! entry", () => {
    const root = project("docaf-plugins-config-disable-one-");

    const withoutComponent = resolveDocsConfig({
      cwd: root,
      plugin: [`!${DEFAULT_PLUGINS[0]}`],
    });
    expect(withoutComponent.plugins?.allowlist).toEqual([DEFAULT_PLUGINS[1]]);

    const withoutBoth = resolveDocsConfig({
      cwd: root,
      plugin: DISABLE_DEFAULTS,
    });
    expect(withoutBoth.plugins).toBeUndefined();
  });

  it("keeps --plugins as a compatibility warning that selects no packages", () => {
    const root = project("docaf-plugins-config-compat-");

    const config = resolveDocsConfig({ cwd: root, plugins: "component" });

    expect(config.plugins?.allowlist).toEqual([...DEFAULT_PLUGINS]);
    expect(config.warnings.join("\n")).toContain("--plugins");
  });
});

describe("--plugin-config settings", () => {
  it("parses a JSON object into resolved plugin settings", () => {
    const root = project("docaf-plugins-config-settings-");

    const config = resolveDocsConfig({
      cwd: root,
      plugin: ["./plugins/one"],
      pluginConfig: '{"theme":"midnight","flags":{"beta":true}}',
    });

    expect(config.plugins?.settings).toEqual({
      theme: "midnight",
      flags: { beta: true },
    });
  });

  it("accepts an already-parsed settings object", () => {
    const root = project("docaf-plugins-config-settings-object-");

    const config = resolveDocsConfig({
      cwd: root,
      plugin: ["./plugins/one"],
      pluginConfig: { theme: "light" },
    });

    expect(config.plugins?.settings).toEqual({ theme: "light" });
  });

  it("rejects invalid JSON and non-object settings", () => {
    const root = project("docaf-plugins-config-settings-invalid-");

    expectConfigFailure(
      {
        cwd: root,
        plugin: ["./plugins/one"],
        pluginConfig: "{ not json",
      },
      "DOCAF_PLUGIN_CONFIG_INVALID"
    );
    expectConfigFailure(
      {
        cwd: root,
        plugin: ["./plugins/one"],
        pluginConfig: '"just a string"',
      },
      "DOCAF_PLUGIN_CONFIG_INVALID"
    );
  });

  it("attaches --plugin-config settings to the default allowlist", () => {
    const root = project("docaf-plugins-config-settings-defaults-");

    const config = resolveDocsConfig({
      cwd: root,
      pluginConfig: '{"theme":"midnight"}',
    });

    expect(config.plugins?.allowlist).toEqual([...DEFAULT_PLUGINS]);
    expect(config.plugins?.settings).toEqual({ theme: "midnight" });
    expect(config.warnings.join("\n")).not.toContain("--plugin-config");
  });

  it("warns and ignores settings when the defaults and every entry are disabled", () => {
    const root = project("docaf-plugins-config-settings-unused-");

    const config = resolveDocsConfig({
      cwd: root,
      plugin: DISABLE_DEFAULTS,
      pluginConfig: '{"theme":"midnight"}',
    });

    expect(config.plugins).toBeUndefined();
    expect(config.warnings.join("\n")).toContain("--plugin-config");
  });
});

describe("configFingerprint with plugins", () => {
  it("changes when the allowlist or settings change", () => {
    const root = project("docaf-plugins-config-fingerprint-");

    const base = resolveDocsConfig({ cwd: root, plugin: ["./plugins/one"] });
    const otherList = resolveDocsConfig({
      cwd: root,
      plugin: ["./plugins/two"],
    });
    const withSettings = resolveDocsConfig({
      cwd: root,
      plugin: ["./plugins/one"],
      pluginConfig: { theme: "midnight" },
    });

    expect(configFingerprint(otherList)).not.toBe(configFingerprint(base));
    expect(configFingerprint(withSettings)).not.toBe(configFingerprint(base));
    expect(configFingerprint(resolveDocsConfig({ cwd: root, plugin: ["./plugins/one"] }))).toBe(
      configFingerprint(base)
    );
  });

  it("keeps the fingerprint stable across runs with the default allowlist", () => {
    const root = project("docaf-plugins-config-fingerprint-none-");

    const first = resolveDocsConfig({ cwd: root });
    const second = resolveDocsConfig({ cwd: root });

    expect(first.plugins?.allowlist).toEqual([...DEFAULT_PLUGINS]);
    expect(configFingerprint(first)).toBe(configFingerprint(second));
  });
});
