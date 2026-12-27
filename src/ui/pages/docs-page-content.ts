import type { DocletModel, DocPageModel } from "../../models";
import type { DocsNavigationEntry, DocsSectionEntry } from "../views/DocsViews";
import { DocsBodyLayout, DocsSiteLayout } from "../layouts/DocsSiteLayout";
import {
  DocsClassLayout,
  DocsComponentLayout,
  DocsGenericPageLayout,
  DocsHomeLayout,
  DocsPageLayout,
  DocsSourceLayout,
  DocsTutorialLayout,
} from "../layouts/DocsPageLayouts";
import {
  DocsBreadcrumbsView,
  DocsFooterView,
  DocsHeaderView,
  DocsNavigationView,
  DocsPageSectionsView,
  DocsPreviewView,
  DocsRelatedSymbolsView,
  DocsSearchView,
  DocsSourceView,
  DocsStorybookView,
  DocsTableOfContentsView,
  DocsTutorialView,
} from "../views/DocsViews";
import { DocsPageHeaderView } from "../views/DocsPageHeaderView";
import {
  exploreSections,
  navigationEntries,
  navigationItems,
} from "./docs-page-navigation";
import {
  previewFor,
  storybookFor,
  storybookPlaceholder,
} from "./docs-page-preview";
import {
  componentForPage,
  componentRows,
  examples,
  firstDoclet,
  manifest as loadManifest,
  members,
  pageRootDoclet,
  parametersFor,
  returnsFor,
  sections,
  signatureFor,
  sourceFor,
} from "./docs-page-records";
import { searchIndexEntries } from "./docs-page-search";
import type { DocsPageContext } from "./docs-page-types";
import { CLASS_KINDS, text } from "./docs-page-utils";

/**
 * @description Resolves a page's section models into renderer-neutral section entries.
 * @summary Loads the page's ordered sections and, depending on each section's kind, enriches
 * the entry: `signature` sections load the first doclet's signature, parameters, and returns;
 * `members` sections load member rows; `examples` sections load examples; component property and
 * event sections replace content with the component's input or output rows; and `source`
 * sections load the source location (and file name as code) for the first doclet.
 * @param {DocsPageContext} ctx - Page context providing the database and queries.
 * @param {DocPageModel} page - The page whose sections are resolved.
 * @returns {Promise<DocsSectionEntry[]>} The section entries in section order.
 * @function sectionEntries
 * @category UI
 * @memberOf module:docaf
 */
export async function sectionEntries(
  ctx: DocsPageContext,
  page: DocPageModel
): Promise<DocsSectionEntry[]> {
  const models = await sections(ctx, page);
  const entries: DocsSectionEntry[] = [];
  for (const section of models) {
    const entry: DocsSectionEntry = {
      uid: section.uid,
      key: section.key,
      kind: section.kind,
      title: section.title,
      content: section.content,
    };
    if (section.kind === "signature") {
      const doclet = await firstDoclet(ctx, section.docletUids);
      if (doclet) {
        const signature = await signatureFor(ctx, doclet);
        entry.members = signature
          ? [
              {
                uid: signature.uid,
                name: signature.name ?? doclet.name,
                kind: "signature",
                signature: signature.signatureText,
                description: signature.description ?? doclet.summary,
                anchor: doclet.anchor,
              },
            ]
          : undefined;
        entry.parameters = await parametersFor(ctx, signature);
        entry.returns = await returnsFor(ctx, signature);
      }
    } else if (section.kind === "members") {
      entry.members = await members(ctx, section.docletUids);
    } else if (section.kind === "examples") {
      entry.examples = await examples(ctx, section.docletUids);
    } else if (
      section.kind === "component-properties" ||
      section.kind === "component-events"
    ) {
      entry.content = undefined;
      const component = await componentForPage(ctx, page);
      if (component)
        entry.members = await componentRows(
          ctx,
          component,
          section.kind === "component-properties"
        );
    } else if (section.kind === "source") {
      const doclet = await firstDoclet(ctx, section.docletUids);
      const source = await sourceFor(ctx, doclet);
      if (source) {
        entry.source = source;
        entry.code = source.fileName;
      }
    }
    entries.push(entry);
  }
  return entries;
}

/**
 * @description Composes the complete nested layout graph for a known page.
 * @summary Loads the manifest, sidebar navigation, root doclet, sections and
 * search index from the database, then assembles the site chrome (header,
 * footer, sidebar, table of contents) and the kind-specific content layout
 * chosen by {@link contentFor}.
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   participant C as Renderer
 *   participant S as DocsPageService
 *   participant Q as DocsQueryService
 *   participant D as DocsDatabase
 *   C->>S: layoutFor(page)
 *   activate S
 *   S->>D: manifest / navigation / sections / search
 *   activate D
 *   D-->>S: models
 *   deactivate D
 *   S->>Q: findDocletByUid / findNavigation
 *   activate Q
 *   Q-->>S: records
 *   deactivate Q
 *   S-->>C: DocsSiteLayout
 *   deactivate S
 * @param {DocsPageContext} ctx - Page context providing the database, queries, and options.
 * @param {DocPageModel} page - the page record to compose the layout for.
 * @returns {Promise<DocsSiteLayout>} the complete site layout graph.
 * @function layoutFor
 * @category UI
 * @memberOf module:docaf
 */
export async function layoutFor(
  ctx: DocsPageContext,
  page: DocPageModel
): Promise<DocsSiteLayout> {
  const manifest = await loadManifest(ctx);
  const navItems = await navigationItems(ctx, page);
  const entries = await navigationEntries(navItems);
  const rootDoclet = await pageRootDoclet(ctx, page);
  const sections = await sectionEntries(ctx, page);
  const toc = sections
    .filter((section) => Boolean(section.title))
    .map((section) => ({
      label: section.title as string,
      anchor: `section-${section.key}`,
      level: 2,
    }));

  const searchEntries = await searchIndexEntries(ctx);
  const header = new DocsHeaderView({
    brand: text(manifest?.projectName) ?? "Documentation",
    version: text(manifest?.projectVersion),
  });
  const footer = new DocsFooterView({
    text: `${text(manifest?.projectName) ?? "Documentation"} · ${
      text(manifest?.projectVersion) ?? ""
    }`.trim(),
  });
  const sidebar = new DocsNavigationView({
    title: "Documentation",
    items: entries,
    search: new DocsSearchView({ entries: searchEntries }),
  });
  const content = await contentFor(ctx, page, {
    sections,
    toc,
    rootDoclet,
    entries,
  });

  return new DocsSiteLayout({
    route: page.route,
    title: page.title,
    pageUid: page.uid,
    header,
    footer,
    body: new DocsBodyLayout({
      sidebar,
      toc: new DocsTableOfContentsView({
        title: "On this page",
        items: toc,
      }),
      content,
    }),
  });
}

/**
 * @description Chooses and composes the kind-specific content layout for a known page.
 * @summary Builds the breadcrumbs, page header (with resolved source file when the root doclet
 * has one), sections view, and related-symbol list (up to eight same-kind sibling routes), then
 * selects the layout by page kind: `component` attaches the live preview and Storybook views;
 * `tutorial` composes the merged tutorial content; `source` attaches the source view; `home`
 * attaches explore sections; kinds in {@link CLASS_KINDS} use the class layout; everything else
 * uses the generic page layout.
 * @param {DocsPageContext} ctx - Page context providing the database and queries.
 * @param {DocPageModel} page - The page being rendered.
 * @param {{ sections: DocsSectionEntry[]; toc: { label: string; anchor?: string; level?: number }[]; rootDoclet?: DocletModel; entries: DocsNavigationEntry[] }} context
 * - Precomputed sections, table of contents, root doclet, and navigation entries.
 * @returns {Promise<DocsPageLayout>} The composed kind-specific page layout.
 * @function contentFor
 * @category UI
 * @memberOf module:docaf
 */
export async function contentFor(
  ctx: DocsPageContext,
  page: DocPageModel,
  context: {
    sections: DocsSectionEntry[];
    toc: { label: string; anchor?: string; level?: number }[];
    rootDoclet?: DocletModel;
    entries: DocsNavigationEntry[];
  }
): Promise<DocsPageLayout> {
  const breadcrumbs = new DocsBreadcrumbsView({
    items: [
      { label: "Home", route: "/" },
      { label: page.kind },
      { label: page.title },
    ],
  });
  const rootSource = await sourceFor(ctx, context.rootDoclet);
  const header = new DocsPageHeaderView({
    title: page.title,
    kind: page.kind,
    category: context.rootDoclet?.category,
    summary: text(context.rootDoclet?.summary),
    sourceFile:
      context.rootDoclet?.sourceId && rootSource.fileName !== "unknown"
        ? rootSource.fileName
        : undefined,
  });
  const sections = new DocsPageSectionsView({ items: context.sections });
  const related = new DocsRelatedSymbolsView({
    items: context.entries
      .flatMap((entry) => [entry, ...(entry.children ?? [])])
      .filter(
        (entry) =>
          Boolean(entry.route) &&
          entry.route !== page.route &&
          (!entry.kind || entry.kind === page.kind)
      )
      .slice(0, 8),
  });

  if (page.kind === "component") {
    const preview = await previewFor(ctx, page);
    const storybook = await storybookFor(ctx, page);
    return new DocsComponentLayout({
      kind: page.kind,
      breadcrumbs,
      header,
      preview: new DocsPreviewView({ preview }),
      storybook: new DocsStorybookView({
        preview: storybook ?? storybookPlaceholder(page),
      }),
      sections,
      related,
    });
  }
  if (page.kind === "tutorial")
    return new DocsTutorialLayout({
      kind: page.kind,
      header,
      tutorial: new DocsTutorialView({
        content: context.sections
          .map((section) => section.content)
          .filter((value): value is string => Boolean(value))
          .join("\n\n"),
      }),
    });
  if (page.kind === "source")
    return new DocsSourceLayout({
      kind: page.kind,
      header,
      source: new DocsSourceView({
        source: await sourceFor(ctx, context.rootDoclet),
      }),
    });
  if (page.kind === "home") {
    const explore = await exploreSections(ctx);
    return new DocsHomeLayout({
      kind: page.kind,
      header,
      sections: new DocsPageSectionsView({ items: explore }),
    });
  }
  if (CLASS_KINDS.has(page.kind))
    return new DocsClassLayout({
      kind: page.kind,
      breadcrumbs,
      header,
      sections,
      related,
    });
  return new DocsGenericPageLayout({
    kind: page.kind,
    header,
    sections,
  });
}
