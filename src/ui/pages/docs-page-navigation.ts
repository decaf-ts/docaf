import type { DocNavigationItemModel, DocPageModel } from "../../models";
import type {
  DocsMemberEntry,
  DocsNavigationEntry,
  DocsSectionEntry,
} from "../views/DocsViews";
import type { DocsPageContext } from "./docs-page-types";
import { byOrderThenUid } from "./docs-page-utils";

/**
 * @description Loads the navigation items that apply to a page.
 * @summary Resolves the navigation record uid from the page's `navigationUid`, falling back to
 * the service option's `navigationUid` and then `"navigation:main"`, and queries the navigation
 * items for that uid.
 * @param {DocsPageContext} ctx - Page context providing the query service and options.
 * @param {DocPageModel} page - The page whose navigation set is resolved.
 * @returns {Promise<DocNavigationItemModel[]>} The navigation items for the resolved navigation.
 * @function navigationItems
 * @category UI
 * @memberOf module:docaf
 */
export async function navigationItems(
  ctx: DocsPageContext,
  page: DocPageModel
): Promise<DocNavigationItemModel[]> {
  const uid =
    page.navigationUid ?? ctx.options.navigationUid ?? "navigation:main";
  return ctx.queries.findNavigation(uid);
}

/**
 * @description Builds the nested sidebar navigation entries from flat navigation items.
 * @summary Indexes the items by uid and recursively builds child entries (skipping missing,
 * unknown, and already-visited children to prevent cycles), sorted with {@link byOrderThenUid}.
 * When a `root` navigation item is present its children are used as the top level; otherwise
 * parentless items form the top level. Childless items omit their `children` property.
 * @param {DocNavigationItemModel[]} items - Flat navigation items loaded for a navigation uid.
 * @returns {DocsNavigationEntry[]} The nested, ordered navigation entries.
 * @function navigationEntries
 * @category UI
 * @memberOf module:docaf
 */
export function navigationEntries(
  items: DocNavigationItemModel[]
): DocsNavigationEntry[] {
  const byUid = new Map(items.map((item) => [item.uid, item]));
  const build = (
    item: DocNavigationItemModel,
    seen: Set<string>
  ): DocsNavigationEntry => {
    const children = (item.childUids ?? [])
      .map((uid) => byUid.get(uid))
      .filter((child): child is DocNavigationItemModel => Boolean(child))
      .filter((child) => !seen.has(child.uid))
      .sort(byOrderThenUid)
      .map((child) => build(child, new Set([...seen, child.uid])));
    return {
      uid: item.uid,
      label: item.label,
      route: item.route,
      anchor: item.anchor,
      kind: item.kind,
      children: children.length ? children : undefined,
    };
  };
  const roots = items.filter((item) => !item.parentUid).sort(byOrderThenUid);
  const root = roots.find((item) => item.kind === "root");
  const selected = root
    ? (root.childUids ?? [])
        .map((uid) => byUid.get(uid))
        .filter((item): item is DocNavigationItemModel => Boolean(item))
    : roots;
  return selected
    .sort(byOrderThenUid)
    .map((item) => build(item, new Set([item.uid])));
}

/**
 * @description Builds the home page's explore sections, one per page kind.
 * @summary Groups non-home, non-not-found pages by kind, orders the groups by
 * a fixed kind rank, sorts each group's members alphabetically, and records
 * the group size and preview limit for the home cards.
 * @param {DocsPageContext} ctx - Page context providing the docs database.
 * @returns {Promise<DocsSectionEntry[]>} the ordered explore sections.
 * @function exploreSections
 * @category UI
 * @memberOf module:docaf
 */
export async function exploreSections(
  ctx: DocsPageContext
): Promise<DocsSectionEntry[]> {
  const entries: DocsSectionEntry[] = [];
  const pages = await ctx.database.pages.select().execute();
  const labels: Record<string, string> = {
    tutorial: "Tutorials",
    page: "Guides",
    component: "Components",
    class: "Classes",
    interface: "Interfaces",
    function: "Functions",
    module: "Modules",
    namespace: "Namespaces",
    typedef: "Types",
    enum: "Enums",
    mixin: "Mixins",
    external: "Externals",
    source: "Sources",
  };
  const rank: Record<string, number> = {
    tutorial: 0,
    page: 1,
    component: 2,
    class: 3,
    interface: 4,
    function: 5,
    module: 6,
    namespace: 7,
    typedef: 8,
    enum: 9,
    mixin: 10,
    external: 11,
    source: 12,
  };
  const groups = new Map<string, DocsMemberEntry[]>();
  for (const page of pages) {
    if (page.kind === "home" || page.kind === "notfound") continue;
    const key = page.kind || "other";
    const list = groups.get(key) ?? [];
    list.push({
      uid: page.uid,
      name: page.title,
      kind: page.kind,
      route: page.route,
    });
    groups.set(key, list);
  }
  const ordered = [...groups.entries()].sort(
    ([a], [b]) =>
      (rank[a] ?? 99) - (rank[b] ?? 99) ||
      (labels[a] ?? a).localeCompare(labels[b] ?? b)
  );
  for (const [key, members] of ordered) {
    const title =
      labels[key] ?? `${key.charAt(0).toUpperCase()}${key.slice(1)}s`;
    members.sort((a, b) => a.name.localeCompare(b.name));
    entries.push({
      uid: `home:${key}`,
      key,
      kind: "members",
      title,
      count: members.length,
      previewLimit: 6,
      members,
    });
  }
  return entries;
}
