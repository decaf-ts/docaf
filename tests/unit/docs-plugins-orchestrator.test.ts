import fs from "node:fs";
import path from "node:path";
import { resolveDocsConfig } from "../../src/cli/config";
import { resolveDocsInputs } from "../../src/cli/inputs";
import { DocsCliOrchestrator } from "../../src/cli/orchestrator";
import type { ResolvedDocsConfig } from "../../src/cli/types";
import type { DocsPluginsCatalog } from "../../src/plugins/types";
import {
  REPO_ROOT,
  cleanupTempDirs,
  copyFixture,
  makeTempDir,
  readJson,
  writeFile,
} from "../support/harness";

jest.setTimeout(120000);

const TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      skipLibCheck: true,
    },
    include: ["src/**/*.ts"],
  },
  null,
  2
);

const persistentTempRoots: string[] = [];

function fixtureTempDir(prefix: string): string {
  const base = path.join(REPO_ROOT, "tests", "fixtures", "plugins");
  const directory = fs.mkdtempSync(path.join(base, prefix));
  persistentTempRoots.push(directory);
  return directory;
}

function docsProject(
  prefix: string,
  options: { fixtureTemp?: boolean } = {}
): string {
  const root = options.fixtureTemp
    ? fixtureTempDir(prefix)
    : makeTempDir(prefix);
  copyFixture("vertical-slice/src", path.join(root, "src"));
  writeFile(root, "tsconfig.json", TSCONFIG);
  writeFile(
    root,
    "package.json",
    JSON.stringify({ name: "plugins-orchestrator-fixture", version: "1.0.0" })
  );
  return root;
}

// A CommonJS copy of the API-only fixture. The CLI loads plugin entry modules
// with the default dynamic-import loader; under Jest's CJS interop an ESM
// namespace also exposes a synthetic null-prototype `default` object, whereas
// a real Node ESM namespace does not. The CJS copy exercises the same host,
// catalog, cache, and fingerprint paths through the unmodified default loader.
function installApiOnlyPlugin(root: string): string {
  const directory = path.join(root, "plugins", "api-only");
  copyFixture("plugins/api-only-plugin", directory);
  writeFile(
    directory,
    "package.json",
    JSON.stringify(
      {
        name: "@docaf-fixtures/api-only-plugin",
        version: "1.0.0",
        private: true,
        main: "./index.cjs",
        decaf: {
          plugin: {
            apiVersion: 2,
            id: "api-only-fixture",
            capabilities: ["panels", "theme", "i18n", "docs"],
            entry: "./index.cjs",
          },
        },
      },
      null,
      2
    )
  );
  writeFile(
    directory,
    "index.cjs",
    [
      'const { definePlugin } = require("@decaf-ts/integrations/plugins/sdk");',
      "module.exports = {",
      "  plugin: definePlugin({",
      '    id: "api-only-fixture",',
      "    setup(context) {",
      "      context.registry.registerPanel({",
      '        kind: "panel",',
      '        id: "api-only.panel",',
      '        slot: "docs.sidebar",',
      '        title: "API only",',
      "        order: 10,",
      "      });",
      "      context.registry.registerTheme({",
      '        kind: "theme",',
      '        id: "api-only.theme",',
      '        name: "api-only",',
      '        stylesheets: ["./assets/api-only.css"],',
      "      });",
      "      context.registry.registerLocaleNamespace({",
      '        kind: "locale",',
      '        id: "api-only.locale",',
      '        namespace: "api-only",',
      '        files: ["./assets/api-only.en.json"],',
      "      });",
      "    },",
      "  }),",
      "};",
      "",
    ].join("\n")
  );
  return directory;
}

// D6 made the two generator plugins default-on. These tests exercise the
// explicit-allowlist fixture in isolation, so the defaults are disabled with
// `!` entries; default-on/orchestration behaviour is covered by
// tests/integration/docs-generator-plugins.test.ts against the built CLI.
const DISABLE_DEFAULT_PLUGINS = [
  "!@decaf-ts/docaf-plugin-component",
  "!@decaf-ts/docaf-plugin-storybook",
];

function pluginConfig(root: string, plugin: string): ResolvedDocsConfig {
  return resolveDocsConfig({
    cwd: root,
    plugin: [...DISABLE_DEFAULT_PLUGINS, plugin],
  });
}

interface SnapshotManifest {
  fingerprint: string;
}

function catalogOf(root: string): DocsPluginsCatalog {
  return readJson<DocsPluginsCatalog>(
    path.join(root, ".decaf-docs", "plugins.json")
  );
}

afterAll(() => {
  for (const directory of persistentTempRoots) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
  cleanupTempDirs();
});

describe("DocsCliOrchestrator with plugins", () => {
  it("writes plugins.json and reports the plugin summary", async () => {
    const root = docsProject("docaf-plugins-orchestrator-summary-", {
      fixtureTemp: true,
    });
    const plugin = installApiOnlyPlugin(root);
    const config = pluginConfig(root, plugin);

    const summary = await new DocsCliOrchestrator(config).snapshot();

    expect(summary.plugins).toEqual({
      count: 1,
      ids: ["api-only-fixture"],
      digest: expect.stringMatching(/^[a-f0-9]{64}$/),
      catalogPath: path.join(root, ".decaf-docs", "plugins.json"),
    });
    const catalog = catalogOf(root);
    expect(catalog.plugins).toHaveLength(1);
    expect(catalog.plugins[0].id).toBe("api-only-fixture");
    expect(
      catalog.plugins[0].contributions.map((entry) => entry.kind)
    ).toEqual(["panel", "theme", "locale"]);
    expect(catalog.digest).toBe(summary.plugins?.digest);
  });

  it("reuses the cache and rewrites a byte-identical catalog", async () => {
    const root = docsProject("docaf-plugins-orchestrator-cache-", {
      fixtureTemp: true,
    });
    const plugin = installApiOnlyPlugin(root);
    const config = pluginConfig(root, plugin);

    const first = await new DocsCliOrchestrator(config).snapshot();
    const catalogPath = path.join(root, ".decaf-docs", "plugins.json");
    const firstBytes = fs.readFileSync(catalogPath, "utf8");

    const second = await new DocsCliOrchestrator(config).snapshot();
    const secondBytes = fs.readFileSync(catalogPath, "utf8");

    expect(first.cacheHit).toBe(false);
    expect(second.cacheHit).toBe(true);
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(secondBytes).toBe(firstBytes);
    expect(second.plugins?.digest).toBe(first.plugins?.digest);
  });

  it("changes the catalog digest and build fingerprint when the entry changes", async () => {
    const root = docsProject("docaf-plugins-orchestrator-change-", {
      fixtureTemp: true,
    });
    const plugin = installApiOnlyPlugin(root);
    const config = pluginConfig(root, plugin);

    const before = await new DocsCliOrchestrator(config).snapshot();
    const beforeCatalog = catalogOf(root);
    const beforeManifest = readJson<SnapshotManifest>(
      path.join(root, ".decaf-docs", "build-cache.json")
    );

    fs.appendFileSync(
      path.join(plugin, "index.cjs"),
      "\nmodule.exports.changed = true;\n"
    );

    const after = await new DocsCliOrchestrator(config).snapshot();
    const afterCatalog = catalogOf(root);
    const afterManifest = readJson<SnapshotManifest>(
      path.join(root, ".decaf-docs", "build-cache.json")
    );

    expect(after.cacheHit).toBe(false);
    expect(afterCatalog.plugins[0].entry.sha256).not.toBe(
      beforeCatalog.plugins[0].entry.sha256
    );
    expect(afterCatalog.digest).not.toBe(beforeCatalog.digest);
    expect(afterManifest.fingerprint).not.toBe(beforeManifest.fingerprint);
    expect(after.fingerprint).not.toBe(before.fingerprint);
    expect(afterManifest.fingerprint).toBe(after.fingerprint);
  });

  it("fails the build with DOCAF_PLUGIN_SETUP_FAILED and writes no catalog", async () => {
    const root = docsProject("docaf-plugins-orchestrator-setup-", {
      fixtureTemp: true,
    });
    const pluginDirectory = path.join(root, "plugins", "broken");
    writeFile(
      pluginDirectory,
      "package.json",
      JSON.stringify(
        {
          name: "@fixture/broken-plugin",
          version: "1.0.0",
          main: "./index.cjs",
          decaf: {
            plugin: { apiVersion: 2, id: "broken-plugin", entry: "./index.cjs" },
          },
        },
        null,
        2
      )
    );
    writeFile(
      pluginDirectory,
      "index.cjs",
      [
        'const { definePlugin } = require("@decaf-ts/integrations/plugins/sdk");',
        "module.exports = {",
        "  plugin: definePlugin({",
        '    id: "broken-plugin",',
        "    setup() {",
        '      throw new Error("setup exploded");',
        "    },",
        "  }),",
        "};",
        "",
      ].join("\n")
    );
    const config = pluginConfig(root, pluginDirectory);

    try {
      await new DocsCliOrchestrator(config).snapshot();
      throw new Error("expected the plugin build to fail");
    } catch (error) {
      const codes = (
        (error as { diagnostics?: { code: string }[] }).diagnostics ?? []
      ).map((entry) => entry.code);
      expect(codes).toContain("DOCAF_PLUGIN_SETUP_FAILED");
    }

    expect(fs.existsSync(path.join(root, ".decaf-docs", "plugins.json"))).toBe(
      false
    );
  });
});

describe("DocsCliOrchestrator with every plugin disabled", () => {
  it("writes no plugins.json and keeps the existing fingerprint derivation", async () => {
    const root = docsProject("docaf-plugins-orchestrator-none-");
    const config = resolveDocsConfig({
      cwd: root,
      plugin: DISABLE_DEFAULT_PLUGINS,
    });
    const expectedFingerprint = resolveDocsInputs(config).fingerprint;

    const summary = await new DocsCliOrchestrator(config).snapshot();

    expect(config.plugins).toBeUndefined();
    expect(summary.plugins).toBeUndefined();
    expect(summary.fingerprint).toBe(expectedFingerprint);
    expect(summary.cacheHit).toBe(false);
    expect(
      readJson<SnapshotManifest>(
        path.join(root, ".decaf-docs", "build-cache.json")
      ).fingerprint
    ).toBe(expectedFingerprint);
    expect(fs.existsSync(path.join(root, ".decaf-docs", "plugins.json"))).toBe(
      false
    );

    const cached = await new DocsCliOrchestrator(config).snapshot();
    expect(cached.cacheHit).toBe(true);
    expect(cached.fingerprint).toBe(expectedFingerprint);
  });
});
