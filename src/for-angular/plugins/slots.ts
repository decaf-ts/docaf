import type { PanelContribution } from "@decaf-ts/ui-decorators/plugin";

/**
 * @description Plugin id owning docaf's built-in default panel bundle.
 * @summary Every region of the rendered site is a named `docs-plugin-v1` slot
 * whose default panel is registered under this plugin id with a stable panel id
 * equal to the slot key (see `tests/fixtures/docs-baseline/docs-plugin-v1.json`).
 * An E1 `replaces` contribution targets that id within the same slot.
 * @const DOCS_DEFAULT_PLUGIN_ID
 * @category Plugins
 * @memberOf module:docaf
 */
export const DOCS_DEFAULT_PLUGIN_ID = "@decaf-ts/docaf";

/**
 * @description Version of the frozen docs slot vocabulary.
 * @summary Mirrors `docs-plugin-v1`; adding a new root slot requires a minor
 * vocabulary bump rather than an implicit host change.
 * @const DOCS_SLOT_VOCABULARY_VERSION
 * @category Plugins
 * @memberOf module:docaf
 */
export const DOCS_SLOT_VOCABULARY_VERSION = 1;

/**
 * @description Every named region slot in the `docs-plugin-v1` vocabulary.
 * @summary Transcribed from the approved plugin-architecture plan section 4.2
 * (slot table) and the frozen `tests/fixtures/docs-baseline/docs-plugin-v1.json`
 * fixture: site/body/header/footer/sidebar/search/toc/breadcrumbs, the symbol
 * content regions, the page-level and leaf slots. Each entry becomes a built-in
 * default panel registered by {@link defaultPanelContributions}.
 * @const DOCS_REGION_SLOTS
 * @category Plugins
 * @memberOf module:docaf
 */
export const DOCS_REGION_SLOTS = [
  "docs.layout.site",
  "docs.layout.body",
  "docs.header",
  "docs.footer",
  "docs.sidebar",
  "docs.navigation",
  "docs.search",
  "docs.toc",
  "docs.breadcrumbs",
  "docs.symbol",
  "docs.signature",
  "docs.parameters",
  "docs.returns",
  "docs.members",
  "docs.examples",
  "docs.code",
  "docs.component",
  "docs.preview",
  "docs.storybook",
  "docs.source",
  "docs.tutorial",
  "docs.sections",
  "docs.related",
] as const;

/**
 * @description Page-kind slots resolved from a page's layout tag or kind.
 * @const DOCS_PAGE_KIND_SLOTS
 * @category Plugins
 * @memberOf module:docaf
 */
export const DOCS_PAGE_KIND_SLOTS = [
  "docs.page.class",
  "docs.page.component",
  "docs.page.tutorial",
  "docs.page.source",
  "docs.page.home",
  "docs.page.generic",
] as const;

/**
 * @description Optional leaf slots that reuse the existing semantic tag as the
 * slot key.
 * @const DOCS_LEAF_SLOTS
 * @category Plugins
 * @memberOf module:docaf
 */
export const DOCS_LEAF_SLOTS = [
  "docs.text",
  "docs.heading",
  "docs.link",
  "docs.brand",
  "docs.markdown",
  "docs.signature.name",
  "docs.signature.parameters",
  "docs.signature.returns",
] as const;

/**
 * @description Complete `docs-plugin-v1` slot vocabulary.
 * @const DOCS_SLOT_VOCABULARY
 * @category Plugins
 * @memberOf module:docaf
 */
export const DOCS_SLOT_VOCABULARY = [
  ...DOCS_REGION_SLOTS,
  ...DOCS_PAGE_KIND_SLOTS,
  ...DOCS_LEAF_SLOTS,
] as const;

/**
 * @description A `docs-plugin-v1` slot key.
 * @typedef {(typeof DOCS_SLOT_VOCABULARY)[number]} DocsSlotKey
 * @category Plugins
 * @memberOf module:docaf
 */
export type DocsSlotKey = (typeof DOCS_SLOT_VOCABULARY)[number];

const CLASS_KINDS = new Set([
  "class",
  "interface",
  "enum",
  "typedef",
  "namespace",
  "module",
  "function",
  "mixin",
  "external",
]);

const LAYOUT_TO_SLOT: Record<string, DocsSlotKey> = {
  "docs.layout.site": "docs.layout.site",
  "docs.layout.body": "docs.layout.body",
  "docs.layout.class": "docs.page.class",
  "docs.layout.component": "docs.page.component",
  "docs.layout.tutorial": "docs.page.tutorial",
  "docs.layout.source": "docs.page.source",
  "docs.layout.home": "docs.page.home",
  "docs.layout.page": "docs.page.generic",
  "docs.layout.content": "docs.page.generic",
};

/**
 * @description Maps a page layout semantic tag to its `docs.page.*` slot.
 * @summary Unknown layout tags fall back to the generic page slot so every
 * page-kind layout resolves to a named slot.
 * @param {string | undefined} tag - the layout semantic tag (`docs.layout.*`).
 * @returns {DocsSlotKey} the matching page-kind slot.
 * @function docsPageSlotForLayout
 * @category Plugins
 * @memberOf module:docaf
 */
export function docsPageSlotForLayout(tag: string | undefined): DocsSlotKey {
  return (tag && LAYOUT_TO_SLOT[tag]) || "docs.page.generic";
}

/**
 * @description Maps a page `kind` to its `docs.page.*` slot.
 * @param {string | undefined} kind - the page kind (class, component, tutorial, source, home, ...).
 * @returns {DocsSlotKey} the matching page-kind slot.
 * @function docsPageSlotForKind
 * @category Plugins
 * @memberOf module:docaf
 */
export function docsPageSlotForKind(kind: string | undefined): DocsSlotKey {
  const value = (kind ?? "").trim().toLowerCase();
  if (!value) return "docs.page.generic";
  if (value === "component") return "docs.page.component";
  if (value === "tutorial") return "docs.page.tutorial";
  if (value === "source") return "docs.page.source";
  if (value === "home") return "docs.page.home";
  if (CLASS_KINDS.has(value)) return "docs.page.class";
  return "docs.page.generic";
}

/**
 * @description Builds the built-in default bundle for the frozen vocabulary.
 * @summary Every slot gets exactly one default panel owned by
 * {@link DOCS_DEFAULT_PLUGIN_ID} with a stable id equal to the slot key and
 * `order: 0`. The outlet renders the slot's existing template as the default
 * panel body, so no built-in feature is reimplemented. Third-party panels can
 * append beside it or, with E1 `replaces`, target the same id in the same slot.
 * @returns {PanelContribution[]} the built-in default panel contributions.
 * @function defaultPanelContributions
 * @category Plugins
 * @memberOf module:docaf
 */
export function defaultPanelContributions(): PanelContribution[] {
  return DOCS_SLOT_VOCABULARY.map((slot) => ({
    kind: "panel" as const,
    id: slot,
    pluginId: DOCS_DEFAULT_PLUGIN_ID,
    slot,
    order: 0,
    props: { builtin: true },
  }));
}

/**
 * @description Reports whether a contribution is part of docaf's built-in bundle.
 * @param {{ pluginId?: string; props?: Record<string, unknown> }} contribution -
 * the contribution to inspect.
 * @returns {boolean} `true` for the built-in default bundle.
 * @function isDefaultPanel
 * @category Plugins
 * @memberOf module:docaf
 */
export function isDefaultPanel(contribution: {
  pluginId?: string;
  props?: Record<string, unknown>;
}): boolean {
  return (
    contribution.pluginId === DOCS_DEFAULT_PLUGIN_ID &&
    contribution.props?.["builtin"] === true
  );
}

/**
 * @description Compares panels using the API's `order` then `weight` then id.
 * @summary Lower `order` first (omitted last), then lower `weight` (omitted
 * treated as 0), then id, matching the host registry's deterministic ordering.
 * @param {PanelContribution} left - first panel.
 * @param {PanelContribution} right - second panel.
 * @returns {number} a negative, zero, or positive sort result.
 * @function comparePanels
 * @category Plugins
 * @memberOf module:docaf
 */
export function comparePanels(
  left: PanelContribution,
  right: PanelContribution
): number {
  const order =
    (left.order ?? Number.MAX_SAFE_INTEGER) -
    (right.order ?? Number.MAX_SAFE_INTEGER);
  if (order !== 0) return order;
  const weight = (left.weight ?? 0) - (right.weight ?? 0);
  if (weight !== 0) return weight;
  return left.id.localeCompare(right.id);
}

function normalizeRoute(route: string | undefined): string | undefined {
  if (!route) return undefined;
  let value = route.split("#").pop() ?? route;
  const query = value.indexOf("?");
  if (query >= 0) value = value.slice(0, query);
  if (!value.startsWith("/")) value = `/${value}`;
  if (value.length > 1) value = value.replace(/\/+$/, "");
  return value || "/";
}

/**
 * @description Tests a panel's E2 `scope` against a slot context.
 * @summary Each provided dimension (routes, kinds, tags) must match the
 * context; an omitted dimension is unscoped. A scope that names a dimension
 * the context cannot supply does not match.
 * @param {PanelScope | undefined} scope - the contribution scope.
 * @param {import("./context").DocsSlotContext} context - the outlet context.
 * @returns {boolean} `true` when the panel applies to this context.
 * @function panelScopeMatches
 * @category Plugins
 * @memberOf module:docaf
 */
export function panelScopeMatches(
  scope: import("@decaf-ts/ui-decorators/plugin").PanelScope | undefined,
  context: import("./context").DocsSlotContext
): boolean {
  if (!scope) return true;
  if (scope.routes?.length) {
    const route = normalizeRoute(context.route);
    if (!route) return false;
    const routes = scope.routes.map((entry) => normalizeRoute(entry));
    if (!routes.includes(route)) return false;
  }
  if (scope.kinds?.length) {
    const kind = context.pageKind?.toLowerCase();
    if (!kind) return false;
    if (!scope.kinds.some((entry) => entry.toLowerCase() === kind)) return false;
  }
  if (scope.tags?.length) {
    const tags = new Set(context.tags ?? []);
    if (!scope.tags.some((entry) => tags.has(entry))) return false;
  }
  return true;
}

/**
 * @description Selects the ordered panels a slot outlet must render.
 * @summary Applies E2 `scope`, resolves E1 `replaces` against a same-slot
 * panel id, de-duplicates by kind:id (later wins), and sorts by `order` →
 * `weight` → id. Pure: the Angular registry supplies the contribution list and
 * context; tests and future hosts can exercise it without Angular.
 * @param {readonly PanelContribution[]} all - every known panel contribution.
 * @param {string} slot - the outlet slot key (exact match).
 * @param {import("./context").DocsSlotContext} context - the outlet context.
 * @returns {PanelContribution[]} the selected, ordered contributions.
 * @function selectPanelContributions
 * @category Plugins
 * @memberOf module:docaf
 */
export function selectPanelContributions(
  all: readonly PanelContribution[],
  slot: string,
  context: import("./context").DocsSlotContext
): PanelContribution[] {
  const candidates = all.filter(
    (contribution) =>
      contribution.kind === "panel" &&
      contribution.slot === slot &&
      panelScopeMatches(contribution.scope, context)
  );

  const replaced = new Set<string>();
  for (const contribution of candidates) {
    const target = contribution.replaces;
    if (!target) continue;
    const victim = candidates.find(
      (entry) => entry.id === target && entry.slot === contribution.slot
    );
    if (victim) replaced.add(victim.id);
  }

  const byId = new Map<string, PanelContribution>();
  for (const contribution of candidates) {
    if (replaced.has(contribution.id)) continue;
    byId.set(contribution.id, contribution);
  }
  return [...byId.values()].sort(comparePanels);
}
