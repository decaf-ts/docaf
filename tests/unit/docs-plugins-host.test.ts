import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  buildDocsPluginHost,
  setupPluginModule,
} from "../../src/plugins/host";
import { DocsPluginRegistry } from "../../src/plugins/registry";
import type {
  DocsPluginModule,
  DocsPluginModuleLoader,
} from "../../src/plugins/types";
import {
  REPO_ROOT,
  cleanupTempDirs,
  makeTempDir,
  writeFile,
} from "../support/harness";

const FIXTURE_DIR = path.join(
  REPO_ROOT,
  "tests",
  "fixtures",
  "plugins",
  "api-only-plugin"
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

function messagesOf(error: unknown): string {
  return ((error as { diagnostics?: DiagnosticShape[] }).diagnostics ?? [])
    .map((entry) => entry.message)
    .join("\n");
}

async function expectHostFailure(
  promise: Promise<unknown>,
  code: string
): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(codesOf(error)).toContain(code);
    return messagesOf(error);
  }
  throw new Error(`expected plugin host to fail with ${code}`);
}

function writeDiscoveredPlugin(
  root: string,
  folder: string,
  id: string,
  extra: { apiVersion?: number } = {}
): string {
  const directory = path.join(root, "plugins", folder);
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
            apiVersion: extra.apiVersion ?? 2,
            id,
            capabilities: ["panels"],
          },
        },
      },
      null,
      2
    )
  );
  writeFile(directory, "index.mjs", "export {};\n");
  return directory;
}

// Jest's CJS interop exposes an ESM namespace as a null-prototype `default`
// object; a real Node ESM namespace has no `default`. Flatten it so the
// fixture module looks like it does under the production loader.
async function loadFixtureModule(
  entryPath: string
): Promise<DocsPluginModule> {
  const namespace = (await import(pathToFileURL(entryPath).href)) as Record<
    string,
    unknown
  >;
  const module = {
    ...((namespace.default as Record<string, unknown> | undefined) ?? {}),
    ...namespace,
  } as DocsPluginModule;
  delete (module as { default?: unknown }).default;
  return module;
}

function hostOptions(root: string, allowlist: string[]) {
  return {
    root,
    allowlist,
    snapshotDirectory: path.join(root, ".decaf-docs"),
    catalogPath: path.join(root, ".decaf-docs", "plugins.json"),
  };
}

afterAll(() => cleanupTempDirs());

describe("buildDocsPluginHost", () => {
  it("returns undefined when the allowlist is empty", async () => {
    const root = makeTempDir("docaf-plugins-host-empty-");

    await expect(buildDocsPluginHost(hostOptions(root, []))).resolves.toBeUndefined();
  });

  it("builds a deterministic catalog from the API-only fixture", async () => {
    const root = makeTempDir("docaf-plugins-host-fixture-");
    const result = await buildDocsPluginHost({
      ...hostOptions(root, [FIXTURE_DIR]),
      loader: loadFixtureModule,
    });

    expect(result).toBeDefined();
    const catalog = result?.catalog;
    expect(catalog?.schemaVersion).toBe(1);
    expect(catalog?.plugins).toHaveLength(1);
    const entry = catalog?.plugins[0];
    expect(entry).toMatchObject({
      id: "api-only-fixture",
      packageName: "@docaf-fixtures/api-only-plugin",
      version: "1.0.0",
      apiVersion: 2,
      capabilities: ["docs", "i18n", "panels", "theme"],
      entry: { path: "index.mjs" },
    });
    expect(entry?.entry.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(entry?.contributions.map((item) => `${item.kind}:${item.id}`)).toEqual([
      "panel:api-only.panel",
      "theme:api-only.theme",
      "locale:api-only.locale",
    ]);
    for (const contribution of entry?.contributions ?? []) {
      expect(contribution.pluginId).toBe("api-only-fixture");
    }
    expect(entry?.assets.map((asset) => `${asset.kind}:${asset.reference}`)).toEqual([
      "locale:./assets/api-only.en.json",
      "theme:./assets/api-only.css",
    ]);
    for (const asset of entry?.assets ?? []) {
      expect(asset.pluginId).toBe("api-only-fixture");
      expect(asset.remote).toBe(false);
      expect(asset.path).toMatch(/^assets\//);
      expect(asset.target).toMatch(/^assets\/plugins\/api-only-fixture\//);
      expect(asset.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
    expect(catalog?.contributions.panels).toHaveLength(1);
    expect(catalog?.contributions.theme).toHaveLength(1);
    expect(catalog?.contributions.locales).toHaveLength(1);
    expect(result?.catalogPath).toBe(
      path.join(root, ".decaf-docs", "plugins.json")
    );
  });

  it("isolates a failing plugin setup while still processing successful plugins", async () => {
    const root = makeTempDir("docaf-plugins-host-setup-failure-");
    const okDirectory = writeDiscoveredPlugin(root, "ok", "ok-plugin");
    const badDirectory = writeDiscoveredPlugin(root, "bad", "bad-plugin");
    const setupOrder: string[] = [];

    const loader: DocsPluginModuleLoader = async (entryPath) => {
      if (entryPath === path.join(okDirectory, "index.mjs")) {
        return {
          plugin: {
            id: "ok-plugin",
            setup(context: { registry: { registerPanel: (value: unknown) => void } }) {
              setupOrder.push("ok");
              context.registry.registerPanel({
                kind: "panel",
                id: "ok.panel",
                slot: "docs.sidebar",
              });
            },
          },
        } as unknown as DocsPluginModule;
      }
      if (entryPath === path.join(badDirectory, "index.mjs")) {
        return {
          plugin: {
            id: "bad-plugin",
            setup() {
              setupOrder.push("bad");
              throw new Error("setup exploded");
            },
          },
        } as unknown as DocsPluginModule;
      }
      throw new Error(`unexpected entry ${entryPath}`);
    };

    const message = await expectHostFailure(
      buildDocsPluginHost({
        ...hostOptions(root, [okDirectory, badDirectory]),
        loader,
      }),
      "DOCAF_PLUGIN_SETUP_FAILED"
    );

    expect(setupOrder).toEqual(["ok", "bad"]);
    expect(message).toContain("bad-plugin");
    expect(message).toContain("setup exploded");
  });

  it("reports a plugin module load failure", async () => {
    const root = makeTempDir("docaf-plugins-host-load-failure-");
    const directory = writeDiscoveredPlugin(root, "broken", "broken-plugin");
    const loader: DocsPluginModuleLoader = async () => {
      throw new Error("cannot import module");
    };

    const message = await expectHostFailure(
      buildDocsPluginHost({
        ...hostOptions(root, [directory]),
        loader,
      }),
      "DOCAF_PLUGIN_LOAD_FAILED"
    );

    expect(message).toContain("broken-plugin");
    expect(message).toContain("cannot import module");
  });

  it("rejects duplicate plugin ids before loading either plugin", async () => {
    const root = makeTempDir("docaf-plugins-host-duplicate-");
    const first = writeDiscoveredPlugin(root, "first", "duplicate-plugin");
    const second = writeDiscoveredPlugin(root, "second", "duplicate-plugin");
    const loader = jest.fn(async () => ({}) as DocsPluginModule);

    await expectHostFailure(
      buildDocsPluginHost({
        ...hostOptions(root, [first, second]),
        loader,
      }),
      "DOCAF_PLUGIN_DUPLICATE_ID"
    );

    expect(loader).not.toHaveBeenCalled();
  });

  it("never loads an installed-but-unlisted package", async () => {
    const root = makeTempDir("docaf-plugins-host-unlisted-");
    const listed = writeDiscoveredPlugin(root, "listed", "listed-plugin");
    const unlisted = path.join(root, "node_modules", "unlisted-plugin");
    writeFile(
      unlisted,
      "package.json",
      JSON.stringify({
        name: "unlisted-plugin",
        version: "1.0.0",
        main: "./index.mjs",
        decaf: { plugin: { apiVersion: 2, id: "unlisted-plugin" } },
      })
    );
    writeFile(unlisted, "index.mjs", "export {};\n");
    const loader = jest.fn(async () => ({}) as DocsPluginModule);

    const result = await buildDocsPluginHost({
      ...hostOptions(root, [listed]),
      loader,
    });

    expect(result?.catalog.plugins.map((entry) => entry.id)).toEqual([
      "listed-plugin",
    ]);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(loader).toHaveBeenCalledWith(path.join(listed, "index.mjs"));
    expect(loader).not.toHaveBeenCalledWith(
      path.join(unlisted, "index.mjs")
    );
  });

  it("sorts plugins by id regardless of allowlist order", async () => {
    const root = makeTempDir("docaf-plugins-host-sort-");
    const zeta = writeDiscoveredPlugin(root, "zeta", "zeta-plugin");
    const alpha = writeDiscoveredPlugin(root, "alpha", "alpha-plugin");
    const loader: DocsPluginModuleLoader = async () => ({}) as DocsPluginModule;

    const result = await buildDocsPluginHost({
      ...hostOptions(root, [zeta, alpha]),
      loader,
    });

    expect(result?.catalog.plugins.map((entry) => entry.id)).toEqual([
      "alpha-plugin",
      "zeta-plugin",
    ]);
  });

  it("passes resolved settings to every plugin setup", async () => {
    const root = makeTempDir("docaf-plugins-host-settings-");
    const directory = writeDiscoveredPlugin(root, "settings", "settings-plugin");
    const seen: unknown[] = [];
    const loader: DocsPluginModuleLoader = async () => ({
      plugin: {
        id: "settings-plugin",
        setup(context: { settings: unknown }) {
          seen.push(context.settings);
        },
      },
    }) as unknown as DocsPluginModule;
    const settings = {
      theme: "midnight",
      nested: { enabled: true },
    };

    const result = await buildDocsPluginHost({
      ...hostOptions(root, [directory]),
      loader,
      settings,
    });

    expect(seen).toEqual([settings]);
    expect(result?.catalog.settingsDigest).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("setupPluginModule", () => {
  it("runs plugin setup against the host registry and stamps the plugin id", async () => {
    const root = makeTempDir("docaf-plugins-host-order-");
    const directory = writeDiscoveredPlugin(root, "ordered", "ordered-plugin");
    const manifest = {
      name: "@fixture/ordered-plugin",
      id: "ordered-plugin",
      apiVersion: 2 as const,
      capabilities: [],
      dependsOn: {},
    };
    const registry = new DocsPluginRegistry();
    const observed: string[] = [];
    const module = {
      plugin: {
        id: "ordered-plugin",
        setup(context: {
          registry: { registerPanel: (value: unknown) => void };
        }) {
          observed.push("setup");
          context.registry.registerPanel({
            kind: "panel",
            id: "ordered.panel",
            slot: "docs.sidebar",
          });
        },
      },
    } as unknown as DocsPluginModule;

    await setupPluginModule(module, registry, {
      spec: directory,
      packageDir: directory,
      packageName: manifest.name,
      packageVersion: "1.0.0",
      manifest,
      entryPath: path.join(directory, "index.mjs"),
      entryRelativePath: "index.mjs",
      entrySha256: "deadbeef",
    });

    expect(observed).toEqual(["setup"]);
    expect(registry.get("panel", "ordered.panel")?.pluginId).toBe(
      "ordered-plugin"
    );
  });
});
