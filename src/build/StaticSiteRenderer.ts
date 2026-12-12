import type { DocsSnapshotV1 } from "../snapshot/records";
import type { DocsPageService } from "../ui/DocsPageService";
import type { DocsSiteLayout } from "../ui/layouts/DocsSiteLayout";
import {
  highlightCode,
  renderMarkdown,
} from "../for-angular/components/docs-shared";

/**
 * @description One compact entry of the generated page index.
 * @summary Holds only what the runtime needs to link, route and search pages: the
 * canonical route, the static file target, the page title/kind, the breadcrumb
 * trail, the section anchors and the search tokens. It intentionally carries no
 * page body, table or doclet payload; those live in the prebuilt HTML pages.
 * @interface DocsPageIndexEntry
 * @memberOf module:docaf.build
 */
export interface DocsPageIndexEntry {
  /** Deterministic page identifier (the page record uid). */
  uid: string;
  /** Canonical documentation route (e.g. `/docs/classes/Foo`). */
  route: string;
  /** Static page file relative to the site root (e.g. `docs/classes/Foo/index.html`). */
  href: string;
  /** Page title shown in navigation and search results. */
  title: string;
  /** Page kind (class, component, tutorial, ...). */
  kind: string;
  /** Ordered breadcrumb labels for the page. */
  breadcrumbs: string[];
  /** Section anchor ids available on the page. */
  anchors: string[];
  /** Lowercased search tokens derived from the title and breadcrumbs. */
  tokens: string[];
  /** Navigation order hint, when known. */
  order?: number;
}

/**
 * @description One entry of the compact, separate search index payload.
 * @summary Mirrors the fields the docs search UI needs without embedding the
 * full search table in the page index.
 * @interface DocsSearchIndexEntry
 * @memberOf module:docaf.build
 */
export interface DocsSearchIndexEntry {
  /** Deterministic search record uid. */
  uid: string;
  /** Short symbol name used in search results. */
  name: string;
  /** Fully qualified symbol name. */
  longname: string;
  /** Symbol kind (class, method, tutorial, ...). */
  kind: string;
  /** Short summary rendered under the result title, when available. */
  summary?: string;
  /** Canonical route of the page that documents the symbol. */
  route?: string;
  /** In-page anchor of the symbol, when it is a section of a page. */
  anchor?: string;
  /** Search ranking weight used to order results. */
  rank?: number;
  /** Additional lowercased search tokens merged from the source record. */
  tokens?: string[];
}

/**
 * @description Static asset references injected into every generated page.
 * @summary `prefix` is the relative path from the page file back to the site
 * root (`"./"` for the home page, `"../../"` for a two-segment route). The
 * `styles`/`scripts` values are file names relative to the site root.
 * @interface StaticPageAssets
 * @memberOf module:docaf.build
 */
export interface StaticPageAssets {
  /** Relative path from the page file back to the site root. */
  prefix: string;
  /** Stylesheet file names or URLs relative to the site root. */
  styles: string[];
  /** Favicon file name relative to the site root. */
  favicon?: string;
  /** i18n data script file name relative to the site root. */
  i18nScript: string;
  /** `file://` history shim script file name relative to the site root. */
  shimScript: string;
  /** Angular application main script file name relative to the site root. */
  mainScript: string;
  /** Page-index data script file name, when the site ships one. */
  pagesScript?: string;
  /** Search-index data script file name, when the site ships one. */
  searchScript?: string;
  /** Shared navigation data script file name, when the site ships one. */
  navigationScript?: string;
  /** Documentation site title. */
  title: string;
  /** Logo path or URL relative to the site root. */
  logo?: string;
  /** Header navigation links rendered in the site chrome. */
  navLinks: Array<{ label: string; url: string }>;
  /** Project version shown in the header and footer. */
  version?: string;
  /** Deterministic slogan shown in the footer. */
  slogan?: string;
  /** Build identifier shown in the footer. */
  buildId?: string;
  /** Source revision identifier shown in the footer. */
  sourceRevision?: string;
  /** Repository URL linked from the footer. */
  repositoryUrl?: string;
  /** Analytics/tracking snippet injected verbatim into the page head. */
  trackingCode?: string;
  /** Runtime configuration serialized into the page head. */
  config?: Record<string, unknown>;
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normaliseRoute(route: string): string {
  if (!route) return "/";
  let value = route.split("#")[0].split("?")[0];
  if (!value.startsWith("/")) value = `/${value}`;
  if (value.length > 1) value = value.replace(/\/+$/, "");
  return value || "/";
}

function routeSegments(route: string): string[] {
  const normalised = normaliseRoute(route);
  if (normalised === "/") return [];
  return normalised.replace(/^\/+/, "").split("/");
}

/**
 * @description Computes the static file path of a page route.
 * @summary The home route maps to `index.html`; every other route maps to
 * `<route>/index.html`, so the generated tree is directly openable over
 * `file://` and servable by any static host.
 * @param {string} route - canonical docs route.
 * @returns {string} site-relative file path.
 * @function pageFileForRoute
 * @memberOf module:docaf.build
 */
export function pageFileForRoute(route: string): string {
  const segments = routeSegments(route);
  return segments.length ? `${segments.join("/")}/index.html` : "index.html";
}

/**
 * @description Computes a relative link from one static page to another route.
 * @summary Links are plain relative file URLs so they work without JavaScript
 * and over `file://`; an anchor is appended when the target is the same page.
 * @param {string} fromRoute - route of the page containing the link.
 * @param {string} toRoute - route to link to.
 * @param {string} [anchor] - optional in-page anchor.
 * @returns {string} relative href.
 * @function staticHref
 * @memberOf module:docaf.build
 */
export function staticHref(
  fromRoute: string,
  toRoute: string,
  anchor?: string
): string {
  const from = routeSegments(fromRoute);
  const to = routeSegments(toRoute);
  if (
    normaliseRoute(fromRoute) === normaliseRoute(toRoute) &&
    anchor
  ) {
    return `#${anchor}`;
  }
  const parts = [...Array(from.length).fill(".."), ...to, "index.html"];
  const href = parts.join("/") || "index.html";
  return anchor ? `${href}#${anchor}` : href;
}

function prefixForRoute(route: string): string {
  const depth = routeSegments(route).length;
  return depth ? `${"../".repeat(depth)}` : "./";
}

function hashTokens(...values: Array<string | undefined>): string[] {
  const tokens = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    const text = value.toLowerCase();
    for (const token of text.split(/[^a-z0-9]+/)) {
      if (token.length >= 2) tokens.add(token);
    }
  }
  return [...tokens].sort();
}

function searchTokens(record: {
  name?: string;
  longname?: string;
  summary?: string;
  tokens?: string[];
}): string[] {
  const tokens = new Set<string>(record.tokens ?? []);
  for (const token of hashTokens(record.name, record.longname, record.summary)) {
    tokens.add(token);
  }
  return [...tokens].sort();
}

function layoutContent(layout: DocsSiteLayout): any {
  return (layout as unknown as { body?: { content?: any } }).body?.content ?? {};
}

/**
 * @description Builds the compact page index payload from a docs snapshot.
 * @summary Emits one entry per published page with its route, static href,
 * title, kind, breadcrumb labels, section anchors and search tokens. No page
 * body or table data is included.
 * @param {DocsSnapshotV1} snapshot - the validated docs snapshot.
 * @returns {DocsPageIndexEntry[]} the deterministic page index.
 * @function buildPageIndex
 * @memberOf module:docaf.build
 */
export function buildPageIndex(snapshot: DocsSnapshotV1): DocsPageIndexEntry[] {
  const routes = new Map(
    snapshot.tables.routes.map((route) => [route.uid, route] as const)
  );
  return snapshot.tables.pages
    .map((page) => {
      const route = normaliseRoute(page.route);
      const anchors =
        (page.sectionUids ?? [])
          .map((uid) => snapshot.tables.sections.find((s) => s.uid === uid))
          .filter((section): section is NonNullable<typeof section> =>
            Boolean(section)
          )
          .map((section) => `section-${section.key}`);
      const breadcrumbs = ["Home", page.kind, page.title].filter(Boolean);
      const routeRecord = page.routeId ? routes.get(page.routeId) : undefined;
      return {
        uid: page.uid,
        route,
        href: pageFileForRoute(route),
        title: page.title,
        kind: page.kind,
        breadcrumbs,
        anchors: [...new Set(anchors)],
        tokens: hashTokens(page.title, page.kind, routeRecord?.name),
        order: page.order,
      } satisfies DocsPageIndexEntry;
    })
    .sort((a, b) => a.route.localeCompare(b.route) || a.uid.localeCompare(b.uid));
}

/**
 * @description Builds the separate compact search-index payload.
 * @summary Maps every search record to the minimal fields the search UI needs;
 * kept as its own payload so it can be fetched and parsed independently of the
 * page index.
 * @param {DocsSnapshotV1} snapshot - the validated docs snapshot.
 * @returns {DocsSearchIndexEntry[]} ranked search entries.
 * @function buildSearchIndex
 * @memberOf module:docaf.build
 */
export function buildSearchIndex(
  snapshot: DocsSnapshotV1
): DocsSearchIndexEntry[] {
  return [...snapshot.tables.search]
    .map((entry) => ({
      uid: entry.uid,
      name: entry.name,
      longname: entry.longname,
      kind: entry.kind,
      summary: entry.summary,
      route: entry.route,
      anchor: entry.anchor,
      rank: entry.rank,
      tokens: searchTokens(entry),
    }))
    .sort(
      (a, b) => (b.rank ?? 0) - (a.rank ?? 0) || a.uid.localeCompare(b.uid)
    );
}

function renderLink(
  href: string,
  label: string,
  options: { className?: string; external?: boolean } = {}
): string {
  const className = options.className ? ` class="${esc(options.className)}"` : "";
  if (options.external) {
    return `<a${className} href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  }
  return `<a${className} href="${esc(href)}">${esc(label)}</a>`;
}

function renderHeader(assets: StaticPageAssets, fromRoute: string): string {
  const home = staticHref(fromRoute, "/");
  const brand = assets.logo
    ? `<img class="docs-brand-logo" src="${esc(assets.prefix + assets.logo)}" alt="${esc(assets.title)}" width="28" height="28" />`
    : "";
  const navLinks = (assets.navLinks ?? [])
    .map((link) =>
      renderLink(
        /^https?:/i.test(link.url)
          ? link.url
          : staticHref(fromRoute, link.url),
        link.label,
        { className: "docs-header-link", external: /^https?:/i.test(link.url) }
      )
    )
    .join("");
  return `<header class="docs-site-header"><div class="docs-site-header-inner">
  <a class="docs-brand" href="${esc(home)}">${brand}<span>${esc(assets.title)}</span></a>
  ${assets.version ? `<span class="docs-site-version">${esc(assets.version)}</span>` : ""}
  <nav class="docs-header-nav" aria-label="Documentation links">${navLinks}</nav>
  <div class="docs-header-actions"><a class="docs-header-action" href="${esc(home)}">Home</a></div>
</div></header>`;
}

function renderNavigation(
  items: any[],
  fromRoute: string,
  depth = 0
): string {
  if (!Array.isArray(items) || !items.length) return "";
  const entries = items
    .map((item) => {
      const children = renderNavigation(item.children ?? [], fromRoute, depth + 1);
      if (item.route) {
        const href = staticHref(fromRoute, item.route, item.anchor);
        return `<li class="docs-nav-item">${renderLink(href, item.label)}${children}</li>`;
      }
      return `<li class="docs-nav-item docs-nav-group"><span>${esc(item.label)}</span>${children}</li>`;
    })
    .join("");
  return `<ul class="docs-nav${depth ? " docs-nav-nested" : ""}">${entries}</ul>`;
}

function renderSidebar(
  layout: DocsSiteLayout,
  assets: StaticPageAssets,
  fromRoute: string
): string {
  const sidebar = (layout as any).body?.sidebar;
  const items = sidebar?.items ?? [];
  return `<aside class="docs-sidebar" aria-label="Documentation navigation">
  <label class="docs-nav-filter"><input type="search" class="docs-nav-filter-input" placeholder="Filter navigation" aria-label="Filter navigation" /></label>
  <h2 class="docs-sidebar-title">${esc(sidebar?.title ?? "Documentation")}</h2>
  ${renderNavigation(items, fromRoute)}
</aside>`;
}

function renderToc(layout: DocsSiteLayout): string {
  const toc = (layout as any).body?.toc;
  const items = toc?.items ?? [];
  if (!items.length) return "";
  const entries = items
    .map((item: any) => {
      const label = item.anchor
        ? `<a href="#${esc(item.anchor)}">${esc(item.label)}</a>`
        : `<span>${esc(item.label)}</span>`;
      return `<li class="docs-toc-item">${label}</li>`;
    })
    .join("");
  return `<nav class="docs-toc" aria-label="On this page">
  ${toc?.title ? `<h2 class="docs-toc-title">${esc(toc.title)}</h2>` : ""}
  <ul class="docs-toc-list">${entries}</ul>
</nav>`;
}

function renderBreadcrumbs(
  breadcrumbs: any,
  fromRoute: string
): string {
  const items = breadcrumbs?.items ?? [];
  if (!items.length) return "";
  const crumbs = items
    .map((item: any) => {
      if (item.route)
        return `<li class="docs-breadcrumb-item">${renderLink(staticHref(fromRoute, item.route, item.anchor), item.label)}</li>`;
      return `<li class="docs-breadcrumb-item"><span aria-current="page">${esc(item.label)}</span></li>`;
    })
    .join("");
  return `<nav class="docs-breadcrumbs" aria-label="Breadcrumb"><ol class="docs-breadcrumb-list">${crumbs}</ol></nav>`;
}

function renderSymbolHeader(header: any): string {
  if (!header) return "";
  const kind = header.kind
    ? `<span class="docs-symbol-kind">${esc(header.kind)}</span>`
    : "";
  const category = header.category
    ? `<p class="docs-symbol-category">${esc(header.category)}</p>`
    : "";
  const summary = header.summary
    ? `<div class="docs-symbol-summary docs-prose">${renderMarkdown(header.summary)}</div>`
    : "";
  return `<header class="docs-symbol">${kind}<h1 class="docs-symbol-title">${esc(header.title)}</h1>${category}${summary}</header>`;
}

function renderMembersTable(members: any[], fromRoute: string): string {
  if (!Array.isArray(members) || !members.length) return "";
  const rows = members
    .map((member) => {
      const name = member.route
        ? renderLink(
            staticHref(fromRoute, member.route, member.anchor),
            member.name
          )
        : `<span>${esc(member.name)}</span>`;
      const kind = member.kind
        ? `<span class="docs-member-kind">${esc(member.kind)}</span>`
        : "";
      const signature = member.signature
        ? `<code>${esc(member.signature)}</code>`
        : "";
      return `<tr class="docs-member" id="${esc(member.anchor ?? "")}"><td class="docs-member-name">${name}${kind}</td><td class="docs-member-signature">${signature}</td><td class="docs-member-description">${esc(member.description ?? "")}</td></tr>`;
    })
    .join("");
  return `<div class="docs-table-wrap" tabindex="0" role="region" aria-label="Members table"><table class="docs-table docs-member-table"><thead><tr><th scope="col">Name</th><th scope="col">Type / signature</th><th scope="col">Description</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function renderParameters(parameters: any[]): string {
  if (!Array.isArray(parameters) || !parameters.length) return "";
  const rows = parameters
    .map(
      (parameter) =>
        `<tr><td class="docs-parameter-name"><code>${esc(parameter.name)}</code>${parameter.optional ? '<span class="docs-optional" title="optional">?</span>' : ""}</td><td><code>${esc(parameter.typeText ?? "")}</code></td><td><code>${esc(parameter.defaultValue ?? "")}</code></td><td>${esc(parameter.description ?? "")}</td></tr>`
    )
    .join("");
  return `<section class="docs-parameters"><h3 class="docs-parameters-title">Parameters</h3><div class="docs-table-wrap" tabindex="0" role="region" aria-label="Parameters"><table class="docs-table docs-parameters-table"><thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Default</th><th scope="col">Description</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function renderReturns(returns: any[]): string {
  if (!Array.isArray(returns) || !returns.length) return "";
  const rows = returns
    .map(
      (entry) =>
        `<tr><td>${esc(entry.role)}</td><td><code>${esc(entry.typeText ?? "")}</code>${entry.elementTypeText ? ` <span class="docs-returns-element">of ${esc(entry.elementTypeText)}</span>` : ""}</td><td>${esc(entry.description ?? "")}</td></tr>`
    )
    .join("");
  return `<section class="docs-returns"><h3 class="docs-returns-title">Returns</h3><div class="docs-table-wrap" tabindex="0" role="region" aria-label="Returns"><table class="docs-table docs-returns-table"><thead><tr><th scope="col">Role</th><th scope="col">Type</th><th scope="col">Description</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function renderExamples(examples: any[]): string {
  if (!Array.isArray(examples) || !examples.length) return "";
  return `<div class="docs-examples">${examples
    .map((example) => {
      const caption = example.caption
        ? `<h3 class="docs-example-caption">${esc(example.caption)}</h3>`
        : "";
      const language = example.language ?? "text";
      return `<section class="docs-example">${caption}<figure class="docs-code-block"><figcaption class="docs-code-toolbar"><span class="docs-code-language">${esc(language)}</span></figcaption><div class="docs-code-body"><pre class="docs-code"><code>${highlightCode(example.code, language)}</code></pre></div></figure></section>`;
    })
    .join("")}</div>`;
}

function renderSection(section: any, fromRoute: string): string {
  const id = `section-${esc(section.key)}`;
  const title = section.title
    ? `<h2 class="docs-section-title" id="section-title-${esc(section.key)}">${esc(section.title)} <a class="docs-heading-anchor" href="#${id}" aria-label="Link to ${esc(section.title)}" title="Link to this section">#</a></h2>`
    : "";
  if (section.kind === "source") {
    const source = section.source ?? {};
    const file = source.fileName ?? section.code ?? "unknown";
    const location = [source.line, source.column].filter((v: unknown) => v != null).join(":");
    return `<section class="docs-section docs-section-source" id="${id}">${title}<p class="docs-source"><code>${esc(file)}${location ? `:${esc(location)}` : ""}</code></p></section>`;
  }
  if (section.kind === "signature") {
    const member = section.members?.[0] ?? {};
    const signature = member.signature
      ? `<pre class="docs-signature-code"><code>${esc(member.signature)}</code></pre>`
      : "";
    const description = member.description
      ? `<p class="docs-signature-description">${esc(member.description)}</p>`
      : "";
    return `<section class="docs-section docs-section-signature" id="${id}">${title}${signature}${description}${renderParameters(section.parameters ?? [])}${renderReturns(section.returns ?? [])}</section>`;
  }
  const prose = section.content
    ? `<div class="docs-prose">${renderMarkdown(section.content)}</div>`
    : "";
  const members = renderMembersTable(section.members ?? [], fromRoute);
  const examples = renderExamples(section.examples ?? []);
  return `<section class="docs-section docs-section-${esc(section.kind)}" id="${id}">${title}${prose}${members}${examples}</section>`;
}

function renderSections(sections: any, fromRoute: string): string {
  const items = sections?.items ?? [];
  if (!Array.isArray(items) || !items.length) return "";
  return `<div class="docs-sections">${items
    .map((section) => renderSection(section, fromRoute))
    .join("")}</div>`;
}

function renderRelated(related: any, fromRoute: string): string {
  const items = related?.items ?? [];
  if (!items.length) return "";
  return `<section class="docs-related"><h2 class="docs-related-title">Related</h2><ul class="docs-related-list">${items
    .map(
      (item: any) =>
        `<li>${item.route ? renderLink(staticHref(fromRoute, item.route, item.anchor), item.label) : esc(item.label)}</li>`
    )
    .join("")}</ul></section>`;
}

function renderPreview(preview: any, route: string): string {
  if (!preview) return "";
  const key = preview.entry ?? preview.uid ?? "";
  const host = `<div class="docs-preview-host" data-preview-key="${esc(
    key
  )}" data-preview-route="${esc(route)}" data-preview-kind="${esc(
    preview.kind ?? "none"
  )}" data-preview-uid="${esc(preview.uid ?? "")}" data-preview-entry="${esc(
    preview.entry ?? ""
  )}" data-preview-framework="${esc(preview.framework ?? "")}"></div>`;
  const controls = (preview.controls ?? [])
    .map(
      (control: any) =>
        `<li><code>${esc(control.name)}</code>${control.typeText ? `<span class="docs-preview-control-type">${esc(control.typeText)}</span>` : ""}</li>`
    )
    .join("");
  return `<section class="docs-preview" aria-label="Component preview"><header class="docs-preview-header"><h2>${esc(preview.title ?? "Preview")}</h2>${
    preview.framework
      ? `<span class="docs-preview-framework">${esc(preview.framework)}</span>`
      : ""
  }</header>${
    controls
      ? `<div class="docs-preview-controls"><ul class="docs-preview-control-list">${controls}</ul></div>`
      : ""
  }<div class="docs-preview-stage">${host}</div>${
    preview.sourceFile
      ? `<p class="docs-preview-links"><span>Source <code>${esc(preview.sourceFile)}</code></span></p>`
      : ""
  }</section>`;
}

function renderStorybook(preview: any, prefix: string): string {
  if (!preview) return "";
  let url = preview.iframeUrl;
  if (url && !/^(?:[a-z]+:|\/)/i.test(url)) {
    url = `${prefix}${url.replace(/^\.?\//, "")}`;
  }
  if (!url) {
    return `<section class="docs-storybook" id="docs-storybook" aria-label="Storybook story"><header class="docs-storybook-header"><h2>${esc(preview.title ?? "Storybook")}</h2></header><div class="docs-storybook-missing" role="status"><p class="docs-storybook-missing-title">This story is not available in this build</p></div></section>`;
  }
  return `<section class="docs-storybook" id="docs-storybook" aria-label="Storybook story"><header class="docs-storybook-header"><h2>${esc(preview.title ?? "Storybook")}</h2><span class="docs-storybook-badge">Storybook</span><a class="docs-storybook-action docs-storybook-open" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open in Storybook</a></header><div class="docs-storybook-frame"><iframe class="docs-storybook-iframe" src="${esc(url)}" title="${esc(preview.title ?? "Storybook story")}" sandbox="allow-scripts" referrerpolicy="no-referrer" loading="lazy"></iframe></div></section>`;
}

function renderContent(layout: DocsSiteLayout, route: string): string {
  const content = layoutContent(layout);
  const breadcrumbs = renderBreadcrumbs(content.breadcrumbs, route);
  const header = renderSymbolHeader(content.header);
  const sections = renderSections(content.sections, route);
  const related = renderRelated(content.related, route);
  if (content.preview) {
    return `<article class="docs-page docs-component-page">${breadcrumbs}${header}<div class="docs-page-preview">${renderPreview(
      content.preview?.preview,
      route
    )}</div><div class="docs-page-storybook">${renderStorybook(
      content.storybook?.preview,
      prefixForRoute(route)
    )}</div><div class="docs-page-sections">${sections}</div>${related}</article>`;
  }
  if (content.tutorial) {
    return `<article class="docs-page docs-tutorial-page">${header}<div class="docs-page-tutorial docs-prose">${renderMarkdown(
      content.tutorial.content ?? ""
    )}</div></article>`;
  }
  if (content.source) {
    const source = content.source.source ?? {};
    return `<article class="docs-page docs-source-page">${header}<section class="docs-source"><p><code>${esc(
      source.fileName ?? "unknown"
    )}</code></p></section></article>`;
  }
  return `<article class="docs-page docs-class-page">${breadcrumbs}${header}<div class="docs-page-sections">${sections}</div>${related}</article>`;
}

function renderFooter(assets: StaticPageAssets): string {
  return `<footer class="docs-site-footer"><div class="docs-site-footer-inner"><div class="docs-site-footer-main"><span>${esc(
    assets.title
  )}${assets.version ? ` · ${esc(assets.version)}` : ""}</span>${
    assets.repositoryUrl
      ? `<a href="${esc(assets.repositoryUrl)}" target="_blank" rel="noopener noreferrer">Repository</a>`
      : ""
  }</div><div class="docs-site-footer-meta">${
    assets.version ? `<span>Version <strong>${esc(assets.version)}</strong></span>` : ""
  }${assets.buildId ? `<span>Build <code>${esc(assets.buildId)}</code></span>` : ""}${
    assets.sourceRevision
      ? `<span>Source <code>${esc(assets.sourceRevision)}</code></span>`
      : ""
  }</div>${
    assets.slogan
      ? `<p class="docs-site-slogan" data-docs-slogan>${esc(assets.slogan)}</p>`
      : ""
  }</div></footer>`;
}

function assetHref(prefix: string, file: string | undefined): string {
  if (!file) return "";
  if (/^https?:/i.test(file)) return file;
  return `${prefix}${file.replace(/^\.?\//, "")}`;
}

function renderHead(
  title: string,
  route: string,
  assets: StaticPageAssets,
  extraCss: string[]
): string {
  const styles = [...assets.styles, ...extraCss]
    .map(
      (file) =>
        `<link rel="stylesheet" href="${esc(assetHref(assets.prefix, file))}" />`
    )
    .join("\n    ");
  const favicon = assets.favicon
    ? `<link rel="icon" type="image/png" href="${esc(
        assetHref(assets.prefix, assets.favicon)
      )}" />`
    : "";
  const config = assets.config
    ? `<script>globalThis.__DOCAF_DOCS_CONFIG__ = ${JSON.stringify(
        assets.config
      ).replace(/</g, "\\u003c")};</script>`
    : "";
  return `<meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="description" content="${esc(title)} documentation" />
    ${favicon}
    <title>${esc(title)}</title>
    <script>globalThis.process = globalThis.process || { env: { NODE_ENV: "production" } };</script>
    ${config}
    <script>
      (function () {
        try {
          var stored = globalThis.localStorage.getItem("docs-theme");
          if (stored && /^[a-z0-9-]+$/i.test(stored)) {
            document.documentElement.setAttribute("data-theme", stored);
          }
        } catch (error) {
          // Storage can be unavailable on file:// and in private contexts.
        }
      })();
    </script>
    ${assets.trackingCode ?? ""}
    ${styles}`;
}

function renderScripts(route: string, assets: StaticPageAssets): string {
  const tags: string[] = [
    `<script>globalThis.__DOCAF_ASSETS_BASE__ = ${JSON.stringify(
      assets.prefix
    )};</script>`,
  ];
  for (const file of [
    assets.navigationScript,
    assets.pagesScript,
    assets.searchScript,
  ]) {
    if (file) tags.push(`<script src="${esc(assetHref(assets.prefix, file))}"></script>`);
  }
  for (const file of [assets.i18nScript, assets.shimScript, assets.mainScript]) {
    if (file) tags.push(`<script src="${esc(assetHref(assets.prefix, file))}"></script>`);
  }
  const routeScript =
    normaliseRoute(route) === "/"
      ? ""
      : `<script>if (!location.hash) { location.hash = "#${route}"; }</script>\n    `;
  return `${routeScript}${tags.join("\n    ")}`;
}

/**
 * @description Renders one prebuilt static HTML page from a resolved site layout.
 * @summary The page body is fully rendered server-side (title, breadcrumbs,
 * sections, member tables, examples, mermaid source, related links) and wrapped
 * in the docs shell. Interactive scripts are appended so the Angular app can
 * enhance the page when JavaScript is available, while the content remains
 * present and readable without hydration. Component pages expose a deterministic
 * `.docs-preview-host` element carrying the preview key and route metadata.
 * @param {DocsSiteLayout} layout - resolved page layout from {@link DocsPageService}.
 * @param {string} route - canonical route of the page being rendered.
 * @param {StaticPageAssets} assets - asset references and site chrome values.
 * @param {string[]} [extraCss] - additional stylesheets to link.
 * @returns {string} the complete HTML document.
 * @function renderStaticPage
 * @memberOf module:docaf.build
 */
export function renderStaticPage(
  layout: DocsSiteLayout,
  route: string,
  assets: StaticPageAssets,
  extraCss: string[] = []
): string {
  const title = `${layout.title ?? assets.title} · ${assets.title}`;
  const header = renderHeader(assets, route);
  const sidebar = renderSidebar(layout, assets, route);
  const toc = renderToc(layout);
  const content = renderContent(layout, route);
  const footer = renderFooter(assets);
  return `<!doctype html>
<html lang="en">
  <head>
    ${renderHead(title, route, assets, extraCss)}
  </head>
  <body>
    <docs-root>
      <div data-docs-static-page="true" class="docs-static-page">
        ${header}
        <div class="docs-body-layout">
          <div class="dcf-layout-row">
            <div class="dcf-grid-col">${sidebar}</div>
            <main id="docs-main-content" class="docs-body-main">${content}</main>
            <div class="dcf-grid-col">${toc}</div>
          </div>
        </div>
        ${footer}
      </div>
    </docs-root>
    ${renderScripts(route, assets)}
  </body>
</html>
`;
}

/**
 * @description Renders the static content block for the home page.
 * @summary Returns the same `.docs-static-page` wrapper used by per-page files
 * so the Angular root `index.html` can ship real home content before hydration.
 * @param {DocsSiteLayout} layout - resolved home layout.
 * @param {StaticPageAssets} assets - asset references and site chrome values.
 * @returns {string} the home page static HTML fragment.
 * @function renderStaticFragment
 * @memberOf module:docaf.build
 */
export function renderStaticFragment(
  layout: DocsSiteLayout,
  assets: StaticPageAssets
): string {
  return `<div data-docs-static-page="true" class="docs-static-page">${renderHeader(
    assets,
    "/"
  )}<div class="docs-body-layout"><div class="dcf-layout-row"><div class="dcf-grid-col">${renderSidebar(
    layout,
    assets,
    "/"
  )}</div><main id="docs-main-content" class="docs-body-main">${renderContent(
    layout,
    "/"
  )}</main><div class="dcf-grid-col">${renderToc(layout)}</div></div></div>${renderFooter(
    assets
  )}</div>`;
}

/**
 * @description Renders every page of a snapshot plus the home fragment.
 * @summary Hydrates the supplied service's database lazily and resolves each
 * page route into a layout exactly once, yielding one `{ route, file, html }`
 * entry per page and, when a payload builder is supplied, one per-route payload.
 * The home route is returned separately as a fragment for the root
 * `index.html`.
 * @param {DocsPageService} service - page service bound to a hydrated database.
 * @param {DocsSnapshotV1} snapshot - the docs snapshot being built.
 * @param {(route: string) => StaticPageAssets} assetsFor - resolves chrome/assets for a route.
 * @param {string[]} [extraCss] - additional stylesheets to link.
 * @param {(route: string, layout: DocsSiteLayout) => unknown} [payloadFor] - optional
 * builder for the compact per-route layout payloads.
 * @returns {Promise<{ pages: Array<{ route: string; file: string; html: string }>; home?: string; payloads: Array<{ route: string; payload: unknown }> }>} rendered pages, the home fragment, and any built payloads.
 * @function renderStaticSite
 * @memberOf module:docaf.build
 */
export async function renderStaticSite(
  service: DocsPageService,
  snapshot: DocsSnapshotV1,
  assetsFor: (route: string) => StaticPageAssets,
  extraCss: string[] = [],
  payloadFor?: (route: string, layout: DocsSiteLayout) => unknown
): Promise<{
  pages: Array<{ route: string; file: string; html: string }>;
  home?: string;
  payloads: Array<{ route: string; payload: unknown }>;
}> {
  const pages: Array<{ route: string; file: string; html: string }> = [];
  const payloads: Array<{ route: string; payload: unknown }> = [];
  let home: string | undefined;
  const ordered = [...snapshot.tables.pages].sort((a, b) =>
    a.route.localeCompare(b.route)
  );
  for (const page of ordered) {
    const route = normaliseRoute(page.route);
    const layout = await service.resolveLayout(route);
    if (payloadFor) payloads.push({ route, payload: payloadFor(route, layout) });
    const assets = assetsFor(route);
    if (route === "/") {
      home = renderStaticFragment(layout, assets);
      pages.push({
        route,
        file: pageFileForRoute(route),
        html: renderStaticPage(layout, route, assets, extraCss),
      });
      continue;
    }
    pages.push({
      route,
      file: pageFileForRoute(route),
      html: renderStaticPage(layout, route, assets, extraCss),
    });
  }
  return { pages, home, payloads };
}

/**
 * @description Writes rendered pages into a directory tree.
 * @summary Each page is written to its site-relative file path, creating the
 * parent directories as needed. The home page is also written to `index.html`
 * so a generated tree always has a root document.
 * @param {string} directory - site root to write into.
 * @param {Array<{ file: string; html: string }>} pages - rendered pages.
 * @returns {Promise<string[]>} the written paths relative to `directory`.
 * @function writeStaticPages
 * @memberOf module:docaf.build
 */
export async function writeStaticPages(
  directory: string,
  pages: Array<{ file: string; html: string }>
): Promise<string[]> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const written: string[] = [];
  for (const page of pages) {
    const target = path.join(directory, page.file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, page.html, "utf8");
    written.push(page.file);
  }
  return written;
}

export { prefixForRoute };
