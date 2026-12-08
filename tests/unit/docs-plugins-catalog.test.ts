import fs from "node:fs";
import path from "node:path";
import {
  buildPluginsCatalog,
  serializePluginsCatalog,
  settingsDigest,
  writePluginsCatalog,
} from "../../src/plugins/catalog";
import { DocsPluginRegistry } from "../../src/plugins/registry";
import {
  resolveDocsPluginPackage,
  sha256File,
} from "../../src/plugins/resolver";
import type {
  DocsPluginPackage,
  DocsPluginSettings,
} from "../../src/plugins/types";
import { cleanupTempDirs, makeTempDir, writeFile } from "../support/harness";

function writePlugin(
  root: string,
  id: string,
  capabilities: string[] = ["panels"]
): DocsPluginPackage {
  const directory = path.join(root, "plugins", id);
  writeFile(
    directory,
    "package.json",
    JSON.stringify(
      {
        name: `@fixture/${id}`,
        version: "1.0.0",
        type: "module",
        main: "./index.mjs",
        decaf: {
          plugin: {
            apiVersion: 2,
            id,
            capabilities,
            ...(id === "alpha-plugin" ? { order: 1 } : {}),
          },
        },
      },
      null,
      2
    )
  );
  writeFile(directory, "index.mjs", `export const id = ${JSON.stringify(id)};\n`);
  if (id === "alpha-plugin") {
    writeFile(directory, "assets/alpha.css", ".alpha { color: red; }\n");
    writeFile(directory, "assets/alpha.en.json", '{"TITLE":"Alpha"}\n');
  }
  return resolveDocsPluginPackage(root, directory);
}

function alphaRegistry(): DocsPluginRegistry {
  const registry = new DocsPluginRegistry();
  registry.register({
    kind: "panel",
    id: "alpha.panel.second",
    pluginId: "alpha-plugin",
    slot: "docs.sidebar",
    order: 2,
  });
  registry.register({
    kind: "panel",
    id: "alpha.panel.first",
    pluginId: "alpha-plugin",
    slot: "docs.sidebar",
    order: 1,
  });
  registry.register({
    kind: "theme",
    id: "alpha.theme",
    pluginId: "alpha-plugin",
    name: "alpha",
    stylesheets: ["./assets/alpha.css"],
  });
  registry.register({
    kind: "locale",
    id: "alpha.locale",
    pluginId: "alpha-plugin",
    namespace: "alpha",
    files: ["./assets/alpha.en.json"],
  });
  return registry;
}

function zetaRegistry(): DocsPluginRegistry {
  const registry = new DocsPluginRegistry();
  registry.register({
    kind: "page",
    id: "zeta.page",
    pluginId: "zeta-plugin",
    path: "/zeta",
  });
  return registry;
}

afterAll(() => cleanupTempDirs());

describe("buildPluginsCatalog determinism", () => {
  it("sorts plugins by id and contributions by host order", () => {
    const root = makeTempDir("docaf-plugins-catalog-sort-");
    const alpha = writePlugin(root, "alpha-plugin");
    const zeta = writePlugin(root, "zeta-plugin");
    const registry = alphaRegistry();
    for (const contribution of zetaRegistry().list()) {
      registry.register(contribution);
    }

    const catalog = buildPluginsCatalog([zeta, alpha], registry);

    expect(catalog.plugins.map((entry) => entry.id)).toEqual([
      "alpha-plugin",
      "zeta-plugin",
    ]);
    expect(
      catalog.plugins[0].contributions.map((entry) => `${entry.kind}:${entry.id}`)
    ).toEqual([
      "panel:alpha.panel.first",
      "panel:alpha.panel.second",
      "theme:alpha.theme",
      "locale:alpha.locale",
    ]);
    expect(catalog.digest).toMatch(/^[a-f0-9]{64}$/);
  });

  it("pins entry SHA-256 to the plugin entry contents", () => {
    const root = makeTempDir("docaf-plugins-catalog-entry-");
    const alpha = writePlugin(root, "alpha-plugin");
    const catalog = buildPluginsCatalog([alpha], alphaRegistry());

    expect(catalog.plugins[0].entry).toEqual({
      path: "index.mjs",
      sha256: sha256File(path.join(alpha.packageDir, "index.mjs")),
    });
  });

  it("is byte-identical across repeated builds", () => {
    const root = makeTempDir("docaf-plugins-catalog-repeat-");
    const alpha = writePlugin(root, "alpha-plugin");
    const zeta = writePlugin(root, "zeta-plugin");

    const first = buildPluginsCatalog([alpha, zeta], alphaRegistry());
    const second = buildPluginsCatalog([zeta, alpha], alphaRegistry());

    expect(serializePluginsCatalog(second)).toBe(
      serializePluginsCatalog(first)
    );
    expect(second.digest).toBe(first.digest);
  });

  it("changes the catalog digest when the plugin entry changes", () => {
    const root = makeTempDir("docaf-plugins-catalog-entry-change-");
    let alpha = writePlugin(root, "alpha-plugin");
    const before = buildPluginsCatalog([alpha], alphaRegistry());

    writeFile(
      alpha.packageDir,
      "index.mjs",
      "export const id = 'alpha-plugin';\nexport const changed = true;\n"
    );
    alpha = resolveDocsPluginPackage(root, alpha.packageDir);
    const after = buildPluginsCatalog([alpha], alphaRegistry());

    expect(after.plugins[0].entry.sha256).not.toBe(
      before.plugins[0].entry.sha256
    );
    expect(after.digest).not.toBe(before.digest);
  });

  it("pins the catalog digest to the entry hash, not the build time", () => {
    const root = makeTempDir("docaf-plugins-catalog-static-");
    const alpha = writePlugin(root, "alpha-plugin");
    const catalog = buildPluginsCatalog([alpha], alphaRegistry());

    expect(JSON.stringify(catalog)).not.toMatch(/generatedAt|timestamp/i);
    expect(catalog.plugins[0].entry.sha256).toHaveLength(64);
    expect(catalog.digest).toHaveLength(64);
  });

  it("includes local theme and locale asset references with hashes", () => {
    const root = makeTempDir("docaf-plugins-catalog-assets-");
    const alpha = writePlugin(root, "alpha-plugin");
    const catalog = buildPluginsCatalog([alpha], alphaRegistry());

    expect(
      catalog.plugins[0].assets.map((asset) => asset.kind + ":" + asset.path)
    ).toEqual(["locale:assets/alpha.en.json", "theme:assets/alpha.css"]);
    for (const asset of catalog.plugins[0].assets) {
      expect(asset.remote).toBe(false);
      expect(asset.target).toBe(
        `assets/plugins/alpha-plugin/${asset.path}`
      );
      expect(asset.sha256).toBe(
        sha256File(path.join(alpha.packageDir, asset.path as string))
      );
    }
  });

  it("rejects insecure http assets and missing local assets", () => {
    const root = makeTempDir("docaf-plugins-catalog-asset-errors-");
    const insecure = writePlugin(root, "alpha-plugin");
    const insecureRegistry = new DocsPluginRegistry();
    insecureRegistry.register({
      kind: "theme",
      id: "insecure",
      pluginId: "alpha-plugin",
      name: "insecure",
      stylesheets: ["http://example.com/theme.css"],
    });
    expect(() =>
      buildPluginsCatalog([insecure], insecureRegistry)
    ).toThrow(/DOCAF_PLUGIN_ASSET_INVALID|insecure/i);

    const missingRegistry = new DocsPluginRegistry();
    missingRegistry.register({
      kind: "theme",
      id: "missing",
      pluginId: "alpha-plugin",
      name: "missing",
      stylesheets: ["./assets/missing.css"],
    });
    expect(() =>
      buildPluginsCatalog([insecure], missingRegistry)
    ).toThrow(/DOCAF_PLUGIN_ASSET_MISSING|does not exist/i);
  });

  it("allows remote https assets without a local hash", () => {
    const root = makeTempDir("docaf-plugins-catalog-remote-");
    const alpha = writePlugin(root, "alpha-plugin");
    const registry = new DocsPluginRegistry();
    registry.register({
      kind: "theme",
      id: "remote",
      pluginId: "alpha-plugin",
      name: "remote",
      stylesheets: ["https://cdn.example.com/theme.css"],
    });

    const catalog = buildPluginsCatalog([alpha], registry);

    expect(catalog.plugins[0].assets).toEqual([
      {
        pluginId: "alpha-plugin",
        kind: "theme",
        reference: "https://cdn.example.com/theme.css",
        remote: true,
      },
    ]);
  });
});

describe("settingsDigest", () => {
  it("is undefined without settings and key-order independent with settings", () => {
    expect(settingsDigest(undefined)).toBeUndefined();
    const left: DocsPluginSettings = { theme: "midnight", depth: 2 };
    const right: DocsPluginSettings = { depth: 2, theme: "midnight" };

    expect(settingsDigest(left)).toBe(settingsDigest(right));
    expect(settingsDigest(left)).toHaveLength(64);
    expect(settingsDigest({ theme: "light", depth: 2 })).not.toBe(
      settingsDigest(left)
    );
  });

  it("makes the catalog digest depend on plugin settings", () => {
    const root = makeTempDir("docaf-plugins-catalog-settings-");
    const alpha = writePlugin(root, "alpha-plugin");

    const base = buildPluginsCatalog([alpha], alphaRegistry());
    const withSettings = buildPluginsCatalog([alpha], alphaRegistry(), {
      theme: "midnight",
    });

    expect(base.settingsDigest).toBeUndefined();
    expect(withSettings.settingsDigest).toBeDefined();
    expect(withSettings.digest).not.toBe(base.digest);
  });
});

describe("writePluginsCatalog", () => {
  it("writes canonical bytes repeatedly and creates parent directories", async () => {
    const root = makeTempDir("docaf-plugins-catalog-write-");
    const alpha = writePlugin(root, "alpha-plugin");
    const catalog = buildPluginsCatalog([alpha], alphaRegistry());
    const target = path.join(root, "nested", "snapshots", "plugins.json");

    await writePluginsCatalog(target, catalog);
    const first = fs.readFileSync(target, "utf8");

    await writePluginsCatalog(target, catalog);
    const second = fs.readFileSync(target, "utf8");

    expect(second).toBe(first);
    expect(first.endsWith("\n")).toBe(true);
    expect(JSON.parse(first)).toEqual(catalog);
    expect(fs.existsSync(`${target}.${process.pid}.tmp`)).toBe(false);
  });

  it("serializes structurally equal catalogs identically regardless of key order", () => {
    const left = {
      schemaVersion: 1 as const,
      plugins: [],
      contributions: {
        catalogRevision: 1,
        panels: [],
        pages: [],
        flow: [],
        theme: [],
        locales: [],
        generators: [],
      },
      digest: "abc",
    };
    const right = {
      digest: "abc",
      contributions: {
        generators: [],
        locales: [],
        theme: [],
        flow: [],
        pages: [],
        panels: [],
        catalogRevision: 1,
      },
      plugins: [],
      schemaVersion: 1 as const,
    };

    expect(serializePluginsCatalog(right)).toBe(
      serializePluginsCatalog(left)
    );
  });
});
