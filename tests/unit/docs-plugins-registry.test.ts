import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  collectContributions,
  definePlugin,
} from "@decaf-ts/integrations/plugins/sdk";
import {
  collectPluginContributions,
  locale,
  panel,
  theme,
} from "@decaf-ts/ui-decorators/plugin";
import {
  DocsPluginRegistry,
  compareContributions,
  sortContributions,
  validateContribution,
} from "../../src/plugins/registry";
import { setupPluginModule } from "../../src/plugins/host";
import { resolveDocsPluginPackage } from "../../src/plugins/resolver";
import type { DocsPluginModule } from "../../src/plugins/types";
import { REPO_ROOT, cleanupTempDirs } from "../support/harness";

const FIXTURE_DIR = path.join(
  REPO_ROOT,
  "tests",
  "fixtures",
  "plugins",
  "api-only-plugin"
);

@panel({ id: "decorated.panel", slot: "docs.sidebar", order: 2 })
class DecoratedPanel {}

@panel({ id: "decorated.panel.second", slot: "docs.footer", order: 1 })
class DecoratedSecondPanel {}

@theme({ name: "decorated", stylesheets: ["./decorated.css"] })
class DecoratedTheme {}

@locale({ namespace: "decorated", files: ["./decorated.en.json"] })
class DecoratedLocale {}

afterAll(() => cleanupTempDirs());

describe("SDK contribution collection", () => {
  it("collects decorator-authored contributions from class sources", () => {
    const collected = collectContributions([
      DecoratedPanel,
      DecoratedTheme,
      DecoratedLocale,
    ]);

    expect(collected.map((entry) => `${entry.kind}:${entry.id}`).sort()).toEqual(
      [
        "locale:decorated",
        "panel:decorated.panel",
        "theme:decorated",
      ]
    );
    expect(collectPluginContributions(DecoratedPanel)).toEqual([
      expect.objectContaining({
        kind: "panel",
        id: "decorated.panel",
        slot: "docs.sidebar",
      }),
    ]);
  });

  it("de-duplicates by kind and id, keeping the later contribution", () => {
    const collected = collectContributions([
      DecoratedPanel,
      DecoratedPanel,
      DecoratedSecondPanel,
    ]);

    const ids = collected.map((entry) => `${entry.kind}:${entry.id}`);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(
      expect.arrayContaining([
        "panel:decorated.panel",
        "panel:decorated.panel.second",
      ])
    );
  });
});

describe("DocsPluginRegistry", () => {
  it("replaces an existing contribution with the same kind:id", () => {
    const registry = new DocsPluginRegistry();
    const removeFirst = registry.register({
      kind: "panel",
      id: "shared.panel",
      slot: "docs.sidebar",
    });
    registry.register({
      kind: "panel",
      id: "shared.panel",
      slot: "docs.footer",
    });

    expect(registry.size).toBe(1);
    expect(registry.get("panel", "shared.panel")).toMatchObject({
      slot: "docs.footer",
    });

    removeFirst();
    expect(registry.get("panel", "shared.panel")).toBeDefined();
  });

  it("removes an entry only through its own disposer", () => {
    const registry = new DocsPluginRegistry();
    const contribution = {
      kind: "theme" as const,
      id: "removable",
      name: "removable",
      stylesheets: ["./removable.css"],
    };
    const remove = registry.register(contribution);

    expect(registry.size).toBe(1);
    remove();
    expect(registry.get("theme", "removable")).toBeUndefined();
  });

  it("stamps owning plugin ids and exposes a grouped catalog", () => {
    const registry = new DocsPluginRegistry();
    registry.register({
      kind: "panel",
      id: "owned.panel",
      pluginId: "owner",
      slot: "docs.sidebar",
    });
    registry.register({
      kind: "locale",
      id: "owned.locale",
      pluginId: "owner",
      namespace: "owned",
      files: ["./owned.en.json"],
    });

    const catalog = registry.catalog();
    expect(catalog.panels.map((entry) => entry.pluginId)).toEqual(["owner"]);
    expect(catalog.locales.map((entry) => entry.pluginId)).toEqual(["owner"]);
    expect(registry.size).toBe(2);
  });

  it("validates contribution shape before registering", () => {
    const registry = new DocsPluginRegistry();

    expect(() =>
      registry.register({ kind: "panel", id: "", slot: "docs.sidebar" } as never)
    ).toThrow();
    expect(() =>
      registry.register({ kind: "panel", id: "no-slot" } as never)
    ).toThrow();
    expect(() =>
      registry.register({
        kind: "theme",
        id: "no-stylesheets",
        name: "no-stylesheets",
        stylesheets: [],
      })
    ).toThrow();
    expect(registry.size).toBe(0);
  });

  it("sorts contributions deterministically by kind, order, weight and id", () => {
    const contributions = [
      { kind: "locale" as const, id: "z", namespace: "z", files: ["./z.json"] },
      { kind: "panel" as const, id: "late", slot: "s", order: 5 },
      { kind: "panel" as const, id: "early", slot: "s", order: 1 },
      { kind: "panel" as const, id: "beta", slot: "s", weight: 2 },
      { kind: "panel" as const, id: "alpha", slot: "s", weight: 1 },
    ];

    const keys = sortContributions(contributions).map(
      (entry) => `${entry.kind}:${entry.id}`
    );

    expect(keys).toEqual([
      "panel:early",
      "panel:late",
      "panel:alpha",
      "panel:beta",
      "locale:z",
    ]);
    expect(compareContributions(contributions[1], contributions[2])).toBeGreaterThan(
      0
    );
  });

  it("rejects unsupported contribution kinds", () => {
    expect(() =>
      validateContribution({ kind: "widget", id: "x" } as never)
    ).toThrow();
  });
});

describe("setupPluginModule", () => {
  function moduleForFixture(): DocsPluginModule {
    const module = definePlugin({
      id: "decorated-module",
      contributions: [DecoratedPanel, DecoratedTheme, DecoratedLocale],
    });
    return {
      DecoratedPanel,
      DecoratedTheme,
      DecoratedLocale,
      plugin: module,
    } as unknown as DocsPluginModule;
  }

  it("collects decorator contributions and stamps the owning plugin id", async () => {
    const registry = new DocsPluginRegistry();
    const plugin = {
      spec: "/fixtures/decorated-module",
      packageDir: "/fixtures/decorated-module",
      packageName: "@fixture/decorated-module",
      packageVersion: "1.0.0",
      manifest: {
        name: "@fixture/decorated-module",
        id: "decorated-module",
        apiVersion: 2 as const,
        capabilities: [],
        dependsOn: {},
      },
      entryPath: "/fixtures/decorated-module/index.mjs",
      entryRelativePath: "index.mjs",
      entrySha256: "deadbeef",
    };

    await setupPluginModule(moduleForFixture(), registry, plugin);

    expect(registry.size).toBe(3);
    for (const contribution of registry.list()) {
      expect(contribution.pluginId).toBe("decorated-module");
    }
    expect(registry.get("panel", "decorated.panel")?.slot).toBe(
      "docs.sidebar"
    );
    expect(registry.get("theme", "decorated")?.name).toBe("decorated");
    expect(registry.get("locale", "decorated")?.namespace).toBe("decorated");
  });

  it("registers one panel, one theme and one locale from the API-only fixture", async () => {
    const plugin = resolveDocsPluginPackage(REPO_ROOT, FIXTURE_DIR);
    const namespace = (await import(pathToFileURL(plugin.entryPath).href)) as Record<
      string,
      unknown
    >;
    const module = {
      ...((namespace.default as Record<string, unknown> | undefined) ?? {}),
      ...namespace,
    } as DocsPluginModule;
    delete (module as { default?: unknown }).default;
    const registry = new DocsPluginRegistry();

    await setupPluginModule(module, registry, plugin);

    expect(registry.list()).toEqual([
      expect.objectContaining({
        kind: "panel",
        id: "api-only.panel",
        pluginId: "api-only-fixture",
      }),
      expect.objectContaining({
        kind: "theme",
        id: "api-only.theme",
        pluginId: "api-only-fixture",
      }),
      expect.objectContaining({
        kind: "locale",
        id: "api-only.locale",
        pluginId: "api-only-fixture",
      }),
    ]);
    expect(registry.size).toBe(3);
  });
});
