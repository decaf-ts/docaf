import type { AngularBuildHost } from "./angular-build-host";

/**
 * @description Adds the generated "Theming" reference page to the snapshot
 * when it is not already present.
 * @summary Registers the page, its markdown section, route, navigation item,
 * and search entry so the shipped theme contract and semantic tokens are
 * discoverable in the generated site. Returns without changes when the host
 * has no snapshot or the `page:theming` record already exists; the navigation
 * item is only appended when a root navigation item is present and the item is
 * not already registered.
 * @param {AngularBuildHost} host - Shared host whose snapshot receives the page.
 * @returns {void}
 * @function addThemingPage
 * @category Build
 * @memberOf module:docaf.build
 */
export function addThemingPage(host: AngularBuildHost): void {
  const snapshot = host.snapshot;
  if (!snapshot) return;
  const pageUid = "page:theming";
  if (snapshot.tables.pages.some((page) => page.uid === pageUid)) return;
  const content = [
    "Docaf themes are token manifests, not selector patches. Every themed value is declared once and resolved through three tiers.",
    "",
    "## Token tiers",
    "",
    "| Tier | Examples | Owned by |",
    "| --- | --- | --- |",
    "| Primitive | `--docaf-color-blue-600`, `--docaf-space-4`, `--docaf-radius-2` | Core |",
    "| Semantic | `--docs-bg`, `--docs-text`, `--docs-accent`, `--docs-surface`, `--docs-border` | Theme |",
    "| Component | `--docs-header-height`, `--docs-preview-stage-bg`, `--docs-code-bg`, `--docs-focus-ring` | Component + theme |",
    "",
    "## Semantic tokens",
    "",
    "| Token | Purpose |",
    "| --- | --- |",
    "| `--docs-bg` | Page background |",
    "| `--docs-surface` | Raised or muted panels |",
    "| `--docs-border` | Default borders |",
    "| `--docs-text` | Body text |",
    "| `--docs-text-strong` | Headings |",
    "| `--docs-muted` | Secondary text |",
    "| `--docs-accent` | Links, actions and focus |",
    "| `--docs-accent-soft` | Accent tint |",
    "| `--docs-code-bg` | Code blocks |",
    "| `--docs-focus-ring` | Keyboard focus ring |",
    "",
    "## Shipped themes",
    "",
    "| `data-theme` | Colour scheme | Notes |",
    "| --- | --- | --- |",
    "| `light` | light | Default light theme |",
    "| `dark` | dark | Night theme, also follows `prefers-color-scheme` |",
    "| `solar` | light | Warm, high-readability theme |",
    "| `contrast` | dark | High-contrast black and yellow theme |",
    "",
    'The selected theme is persisted under `localStorage("docs-theme")`. Plugins can add a theme by contributing a stylesheet that maps the semantic tier onto primitives.',
  ].join("\n");
  const sectionUid = "section:theming:tokens";
  snapshot.tables.sections.push({
    uid: sectionUid,
    pageUid,
    key: "tokens",
    kind: "markdown",
    title: "Design tokens",
    content,
    order: 0,
    navigationUid: "navigation:main",
    docletUids: [],
  } as (typeof snapshot.tables.sections)[number]);
  snapshot.tables.pages.push({
    uid: pageUid,
    title: "Theming",
    kind: "page",
    route: "/theming",
    layoutId: "layout:docs.layout.page",
    routeId: "route:/theming",
    navigationUid: "navigation:main",
    order: 0,
    docletUids: [],
    sectionUids: [sectionUid],
  } as (typeof snapshot.tables.pages)[number]);
  snapshot.tables.routes.push({
    uid: "route:/theming",
    route: "/theming",
    pageUid,
    kind: "page",
    name: "Theming",
    legacyRoutes: [],
  } as (typeof snapshot.tables.routes)[number]);
  const root = snapshot.tables.navigation.find((item) => item.kind === "root");
  if (
    root &&
    !snapshot.tables.navigation.some(
      (item) => item.uid === "navigation-item:main:theming"
    )
  ) {
    snapshot.tables.navigation.push({
      uid: "navigation-item:main:theming",
      navigationUid: "navigation:main",
      label: "Theming",
      kind: "page",
      route: "/theming",
      order: 9000,
      parentUid: root.uid,
      childUids: [],
    } as (typeof snapshot.tables.navigation)[number]);
    root.childUids = [
      ...(root.childUids ?? []),
      "navigation-item:main:theming",
    ];
  }
  snapshot.tables.search.push({
    uid: "search:theming",
    name: "Theming",
    longname: "Theming",
    kind: "tutorial",
    summary: "Theme contract, semantic tokens and shipped themes.",
    route: "/theming",
    rank: 100,
    tokens: [
      "theming",
      "theme",
      "tokens",
      "design",
      "light",
      "dark",
      "solar",
      "contrast",
    ],
  } as (typeof snapshot.tables.search)[number]);
}
