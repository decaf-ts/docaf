import type { PanelContribution } from "@decaf-ts/ui-decorators/plugin";
import {
  DOCS_DEFAULT_PLUGIN_ID,
  comparePanels,
  defaultPanelContributions,
  docsPageSlotForKind,
  docsPageSlotForLayout,
  panelScopeMatches,
  selectPanelContributions,
} from "../../src/for-angular/plugins/slots";

function panel(
  id: string,
  overrides: Partial<PanelContribution> = {}
): PanelContribution {
  return {
    kind: "panel",
    id,
    slot: "docs.test.slot",
    ...overrides,
  } as PanelContribution;
}

describe("docs-plugin-v1 pure panel selection", () => {
  describe("built-in default bundle", () => {
    it("registers exactly one default panel per vocabulary slot, id = slot", () => {
      const defaults = defaultPanelContributions();
      const ids = defaults.map((entry) => entry.id);

      expect(new Set(ids).size).toBe(defaults.length);
      for (const entry of defaults) {
        expect(entry.kind).toBe("panel");
        expect(entry.pluginId).toBe(DOCS_DEFAULT_PLUGIN_ID);
        expect(entry.slot).toBe(entry.id);
        expect(entry.order).toBe(0);
        expect(entry.props?.["builtin"]).toBe(true);
      }
    });
  });

  describe("ordering", () => {
    it("sorts by order (omitted last), then weight (omitted 0), then id", () => {
      const all = [
        panel("f", { order: undefined, weight: undefined }),
        panel("b", { order: 1, weight: 5 }),
        panel("d", { order: undefined, weight: -5 }),
        panel("a", { order: 2 }),
        panel("c", { order: 1, weight: 2 }),
        panel("e", { order: undefined, weight: 0 }),
      ];

      const ordered = selectPanelContributions(all, "docs.test.slot", {
        slot: "docs.test.slot",
      });

      expect(ordered.map((entry) => entry.id)).toEqual([
        "c",
        "b",
        "a",
        "d",
        "e",
        "f",
      ]);
    });

    it("places the order-0 built-in default before positive-order panels", () => {
      const all = [
        ...defaultPanelContributions(),
        panel("late", { slot: "docs.header", order: 3 }),
        panel("early", { slot: "docs.header", order: 1 }),
      ];

      const ordered = selectPanelContributions(all, "docs.header", {
        slot: "docs.header",
      });

      expect(ordered.map((entry) => entry.id)).toEqual([
        "docs.header",
        "early",
        "late",
      ]);
    });

    it("comparePanels treats a missing weight as 0", () => {
      const left = panel("a", { order: 1 });
      const right = panel("b", { order: 1, weight: -1 });
      expect(comparePanels(left, right)).toBeGreaterThan(0);
      expect(comparePanels(right, left)).toBeLessThan(0);
    });
  });

  describe("E1 replaces", () => {
    it("removes the named built-in default only in the same slot", () => {
      const all = [
        ...defaultPanelContributions(),
        panel("acme.header", {
          slot: "docs.header",
          order: 1,
          replaces: "docs.header",
        }),
      ];

      const header = selectPanelContributions(all, "docs.header", {
        slot: "docs.header",
      });
      expect(header.map((entry) => entry.id)).toEqual(["acme.header"]);

      const footer = selectPanelContributions(all, "docs.footer", {
        slot: "docs.footer",
      });
      expect(footer.map((entry) => entry.id)).toEqual(["docs.footer"]);
    });

    it("ignores a replaces target that is not present in the outlet slot", () => {
      const all = [
        ...defaultPanelContributions(),
        panel("acme.header", {
          slot: "docs.header",
          order: 1,
          replaces: "docs.footer",
        }),
      ];

      const header = selectPanelContributions(all, "docs.header", {
        slot: "docs.header",
      });
      expect(header.map((entry) => entry.id)).toEqual([
        "docs.header",
        "acme.header",
      ]);
    });

    it("does not let a cross-slot contribution remove a built-in default", () => {
      const all = [
        ...defaultPanelContributions(),
        panel("hijack", {
          slot: "docs.footer",
          order: 1,
          replaces: "docs.header",
        }),
      ];

      const header = selectPanelContributions(all, "docs.header", {
        slot: "docs.header",
      });
      expect(header.map((entry) => entry.id)).toEqual(["docs.header"]);
    });
  });

  describe("E2 scope", () => {
    const context = {
      slot: "docs.header",
      route: "/docs/classes/RamAdapter",
      pageKind: "class",
      tags: ["beta", "internal"],
    };

    it("includes routes/kinds/tags that match and excludes mismatches", () => {
      const all = [
        panel("route.match", {
          slot: "docs.header",
          scope: { routes: ["/docs/classes/RamAdapter"] },
        }),
        panel("route.miss", {
          slot: "docs.header",
          scope: { routes: ["/docs/interfaces/Other"] },
        }),
        panel("kind.match", {
          slot: "docs.header",
          scope: { kinds: ["CLASS"] },
        }),
        panel("kind.miss", {
          slot: "docs.header",
          scope: { kinds: ["component"] },
        }),
        panel("tag.match", {
          slot: "docs.header",
          scope: { tags: ["stable", "beta"] },
        }),
        panel("tag.miss", {
          slot: "docs.header",
          scope: { tags: ["gamma"] },
        }),
      ];

      const selected = selectPanelContributions(all, "docs.header", context);
      expect(selected.map((entry) => entry.id).sort()).toEqual([
        "kind.match",
        "route.match",
        "tag.match",
      ]);
    });

    it("leaves omitted scope dimensions unscoped", () => {
      const all = [
        panel("unscoped", { slot: "docs.header" }),
        panel("empty.scope", { slot: "docs.header", scope: {} }),
        panel("partial", {
          slot: "docs.header",
          scope: { kinds: ["class"] },
        }),
      ];

      const selected = selectPanelContributions(all, "docs.header", context);
      expect(selected.map((entry) => entry.id).sort()).toEqual([
        "empty.scope",
        "partial",
        "unscoped",
      ]);
    });

    it("does not match a scope dimension the context cannot supply", () => {
      const bare = { slot: "docs.header" };
      const scopes = [
        panel("route", { slot: "docs.header", scope: { routes: ["/a"] } }),
        panel("kind", { slot: "docs.header", scope: { kinds: ["class"] } }),
        panel("tag", { slot: "docs.header", scope: { tags: ["beta"] } }),
      ];

      for (const entry of scopes) {
        expect(panelScopeMatches(entry.scope, bare)).toBe(false);
      }
      expect(selectPanelContributions(scopes, "docs.header", bare)).toEqual([]);
    });

    it("normalizes route query strings, trailing slashes, and hash routes", () => {
      const scoped = panel("route", {
        slot: "docs.header",
        scope: { routes: ["/docs/classes/RamAdapter/"] },
      });

      expect(
        panelScopeMatches(scoped.scope, {
          slot: "docs.header",
          route: "/docs/classes/RamAdapter?tab=api",
        })
      ).toBe(true);

      expect(
        panelScopeMatches(scoped.scope, {
          slot: "docs.header",
          route: "/#/docs/classes/RamAdapter/",
        })
      ).toBe(true);
    });
  });

  describe("de-duplication", () => {
    it("keeps the later contribution for the same kind:id", () => {
      const all = [
        panel("same", { slot: "docs.header", title: "first" }),
        panel("same", { slot: "docs.header", title: "second" }),
      ];

      const selected = selectPanelContributions(all, "docs.header", {
        slot: "docs.header",
      });

      expect(selected).toHaveLength(1);
      expect(selected[0].title).toBe("second");
    });
  });

  describe("page-kind slot resolution", () => {
    it("maps layout tags to docs.page.* slots", () => {
      expect(docsPageSlotForLayout("docs.layout.class")).toBe("docs.page.class");
      expect(docsPageSlotForLayout("docs.layout.component")).toBe(
        "docs.page.component"
      );
      expect(docsPageSlotForLayout("docs.layout.tutorial")).toBe(
        "docs.page.tutorial"
      );
      expect(docsPageSlotForLayout("docs.layout.source")).toBe(
        "docs.page.source"
      );
      expect(docsPageSlotForLayout("docs.layout.home")).toBe("docs.page.home");
      expect(docsPageSlotForLayout("docs.layout.page")).toBe(
        "docs.page.generic"
      );
      expect(docsPageSlotForLayout("docs.layout.unknown")).toBe(
        "docs.page.generic"
      );
      expect(docsPageSlotForLayout(undefined)).toBe("docs.page.generic");
    });

    it("maps page kinds to docs.page.* slots", () => {
      for (const kind of ["class", "interface", "enum", "function", "module"]) {
        expect(docsPageSlotForKind(kind)).toBe("docs.page.class");
      }
      expect(docsPageSlotForKind("Component")).toBe("docs.page.component");
      expect(docsPageSlotForKind("tutorial")).toBe("docs.page.tutorial");
      expect(docsPageSlotForKind("source")).toBe("docs.page.source");
      expect(docsPageSlotForKind("home")).toBe("docs.page.home");
      expect(docsPageSlotForKind("unknown-kind")).toBe("docs.page.generic");
      expect(docsPageSlotForKind("")).toBe("docs.page.generic");
    });
  });
});
