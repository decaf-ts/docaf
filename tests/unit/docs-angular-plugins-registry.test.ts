import "@angular/compiler";
import fs from "node:fs";
import path from "node:path";
import { Injector, type Type } from "@angular/core";
import type { PanelContribution } from "@decaf-ts/ui-decorators/plugin";
import {
  DOCS_PLUGIN_CATALOG,
  DOCS_PLUGIN_COMPONENTS,
  DocsPluginRegistry,
  type DocsPanelCatalog,
  type DocsPanelComponentRegistry,
} from "../../src/for-angular/plugins/registry";
import {
  DocsPageContextService,
  mergeSlotContext,
} from "../../src/for-angular/plugins/context";
import {
  DOCS_DEFAULT_PLUGIN_ID,
  DOCS_SLOT_VOCABULARY,
  defaultPanelContributions,
} from "../../src/for-angular/plugins/slots";
import { REPO_ROOT } from "../support/harness";

const FIXTURE_PATH = path.join(
  REPO_ROOT,
  "tests/fixtures/docs-baseline/docs-plugin-v1.json"
);

interface VocabularyFixture {
  id: string;
  version: string;
  defaultPanelPluginId: string;
  slots: { slot: string }[];
  pageKindSlots: { slot: string }[];
}

const fixture: VocabularyFixture = JSON.parse(
  fs.readFileSync(FIXTURE_PATH, "utf8")
);

const FIXTURE_SLOTS = [
  ...fixture.slots.map((entry) => entry.slot),
  ...fixture.pageKindSlots.map((entry) => entry.slot),
];

function panel(
  id: string,
  overrides: Partial<PanelContribution> = {}
): PanelContribution {
  return {
    kind: "panel",
    id,
    slot: "docs.header",
    ...overrides,
  } as PanelContribution;
}

function createRegistry(options: {
  catalog?: DocsPanelCatalog;
  components?: DocsPanelComponentRegistry;
} = {}) {
  const injector = Injector.create({
    providers: [
      DocsPageContextService,
      { provide: DOCS_PLUGIN_CATALOG, useValue: options.catalog ?? { panels: [] } },
      { provide: DOCS_PLUGIN_COMPONENTS, useValue: options.components ?? {} },
      DocsPluginRegistry,
    ],
  });
  return {
    injector,
    registry: injector.get(DocsPluginRegistry),
    page: injector.get(DocsPageContextService),
  };
}

function ids(registry: DocsPluginRegistry, slot: string, context?: any) {
  return registry
    .panelsForSlot(slot, context ?? { slot })
    .map((entry) => entry.contribution.id);
}

describe("Angular DocsPluginRegistry", () => {
  describe("built-in defaults against the frozen vocabulary", () => {
    it("covers every slot in docs-plugin-v1.json with id = slot", () => {
      expect(fixture.id).toBe("docs-plugin-v1");
      expect(fixture.defaultPanelPluginId).toBe(DOCS_DEFAULT_PLUGIN_ID);

      const { registry } = createRegistry();
      const builtins = registry
        .allPanels()
        .filter((entry) => entry.pluginId === DOCS_DEFAULT_PLUGIN_ID);

      for (const slot of FIXTURE_SLOTS) {
        const matches = builtins.filter((entry) => entry.id === slot);
        expect(matches).toHaveLength(1);
        expect(matches[0].slot).toBe(slot);
        expect(matches[0].props?.["builtin"]).toBe(true);
      }
    });

    it("transcribes the full slot vocabulary with unique ids", () => {
      const defaults = defaultPanelContributions();
      expect(defaults.map((entry) => entry.id).sort()).toEqual(
        [...DOCS_SLOT_VOCABULARY].sort()
      );
      expect(new Set(defaults.map((entry) => entry.id)).size).toBe(
        defaults.length
      );
    });

    it("resolves the built-in default as builtin for its slot", () => {
      const { registry } = createRegistry();
      const panels = registry.panelsForSlot("docs.header");
      expect(panels[0].builtin).toBe(true);
      expect(panels[0].contribution.id).toBe("docs.header");
      expect(panels[0].contribution.pluginId).toBe(DOCS_DEFAULT_PLUGIN_ID);
    });
  });

  describe("catalog + local merge, ordering, scope", () => {
    it("merges the catalog and local registrations after the default by order", () => {
      const { registry } = createRegistry({
        catalog: {
          panels: [
            panel("catalog.b", { order: 5 }),
            panel("catalog.a", { order: 2, weight: 1 }),
          ],
        },
      });
      registry.register(panel("local.panel", { order: 1 }));

      expect(ids(registry, "docs.header")).toEqual([
        "docs.header",
        "local.panel",
        "catalog.a",
        "catalog.b",
      ]);
    });

    it("filters catalog panels by the merged page context scope", () => {
      const { registry, page } = createRegistry({
        catalog: {
          panels: [
            panel("kind.class", { scope: { kinds: ["class"] } }),
            panel("kind.component", { scope: { kinds: ["component"] } }),
            panel("route.class", {
              scope: { routes: ["/docs/classes/RamAdapter"] },
            }),
            panel("route.other", { scope: { routes: ["/docs/interfaces/Other"] } }),
            panel("tag.beta", { scope: { tags: ["beta"] } }),
            panel("tag.gamma", { scope: { tags: ["gamma"] } }),
          ],
        },
      });
      page.set({
        route: "/docs/classes/RamAdapter",
        pageUid: "uid",
        pageKind: "class",
        tags: ["beta"],
      });

      const selected = registry
        .panelsForSlot("docs.header", { slot: "docs.header" })
        .map((entry) => entry.contribution.id)
        .sort();

      expect(selected).toEqual([
        "docs.header",
        "kind.class",
        "route.class",
        "tag.beta",
      ]);
    });

    it("lets an explicit outlet context override the page context for scope", () => {
      const { registry, page } = createRegistry({
        catalog: {
          panels: [
            panel("kind.class", { scope: { kinds: ["class"] } }),
            panel("kind.component", { scope: { kinds: ["component"] } }),
          ],
        },
      });
      page.set({ pageKind: "class" });

      const selected = registry
        .panelsForSlot("docs.header", {
          slot: "docs.header",
          pageKind: "component",
        })
        .map((entry) => entry.contribution.id)
        .sort();

      expect(selected).toEqual(["docs.header", "kind.component"]);
    });

    it("applies E1 replaces through the registry and leaves other slots intact", () => {
      const { registry } = createRegistry({
        catalog: {
          panels: [
            panel("acme.header", { order: 1, replaces: "docs.header" }),
          ],
        },
      });

      expect(ids(registry, "docs.header")).toEqual(["acme.header"]);
      expect(ids(registry, "docs.footer")).toEqual(["docs.footer"]);
    });
  });

  describe("component resolution", () => {
    class ComponentFromPlugin {}
    class ComponentFromPlainName {}
    class ComponentFromLocal {}

    it("prefers pluginId:name, then the plain name, for catalog panels", () => {
      const { registry } = createRegistry({
        components: {
          "acme:widget": ComponentFromPlugin as Type<unknown>,
          widget: ComponentFromPlainName as Type<unknown>,
        },
      });

      const pluginPanel = panel("plugin.panel", {
        pluginId: "acme",
        component: "widget",
      });
      const plainPanel = panel("plain.panel", {
        pluginId: "other",
        component: "widget",
      });

      expect(registry.resolve(pluginPanel)).toBe(ComponentFromPlugin);
      expect(registry.resolve(plainPanel)).toBe(ComponentFromPlainName);
    });

    it("lets a local registration win over the injected component registry", () => {
      const { registry } = createRegistry({
        components: { "acme:widget": ComponentFromPlugin as Type<unknown> },
      });
      registry.register(
        panel("local.panel", {
          pluginId: "acme",
          component: "widget",
          order: 1,
        }),
        ComponentFromLocal as Type<unknown>
      );

      const resolved = registry
        .panelsForSlot("docs.header")
        .find((entry) => entry.contribution.id === "local.panel");
      expect(resolved?.component).toBe(ComponentFromLocal);
    });

    it("keeps only one contribution per kind:id with the local entry winning", () => {
      const { registry } = createRegistry({
        catalog: {
          panels: [
            panel("shared", { pluginId: "catalog", component: "widget" }),
          ],
        },
        components: { "catalog:widget": ComponentFromPlugin as Type<unknown> },
      });
      registry.register(
        panel("shared", { pluginId: "local", component: "widget" }),
        ComponentFromLocal as Type<unknown>
      );

      const shared = registry
        .panelsForSlot("docs.header")
        .filter((entry) => entry.contribution.id === "shared");

      expect(shared).toHaveLength(1);
      expect(shared[0].contribution.pluginId).toBe("local");
      expect(shared[0].component).toBe(ComponentFromLocal);
    });

    it("removes a local registration when its disposer runs", () => {
      const { registry } = createRegistry({
        components: { "acme:widget": ComponentFromPlugin as Type<unknown> },
      });
      const dispose = registry.register(
        panel("local.panel", {
          pluginId: "acme",
          component: "widget",
          order: 1,
        }),
        ComponentFromLocal as Type<unknown>
      );

      expect(ids(registry, "docs.header")).toContain("local.panel");
      dispose();
      expect(ids(registry, "docs.header")).not.toContain("local.panel");
      expect(
        registry.resolve(
          panel("catalog.panel", { pluginId: "acme", component: "widget" })
        )
      ).toBe(ComponentFromPlugin);
    });
  });

  describe("mergeSlotContext", () => {
    it("fills missing explicit fields from the page context without dropping slot", () => {
      const merged = mergeSlotContext(
        {
          route: "/docs/classes/A",
          pageUid: "uid",
          pageKind: "class",
          tags: ["beta"],
        },
        { slot: "docs.header" }
      );

      expect(merged).toEqual({
        slot: "docs.header",
        route: "/docs/classes/A",
        pageUid: "uid",
        pageKind: "class",
        tags: ["beta"],
      });
    });

    it("lets explicit values override the page context and carries block/children", () => {
      const block = { tag: "docs.text" } as any;
      const children = [{ tag: "docs.heading" }] as any;
      const merged = mergeSlotContext(
        { route: "/base", pageKind: "class" },
        {
          slot: "docs.header",
          route: "/explicit",
          pageKind: "component",
          block,
          children,
        }
      );

      expect(merged.route).toBe("/explicit");
      expect(merged.pageKind).toBe("component");
      expect(merged.block).toBe(block);
      expect(merged.children).toBe(children);
    });
  });
});
