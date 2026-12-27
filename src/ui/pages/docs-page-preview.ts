import type {
  DocComponentModel,
  DocComponentEventModel,
  DocComponentPreviewModel,
  DocComponentPropertyModel,
  DocPageModel,
} from "../../models";
import type {
  DocsPreviewControlEntry,
  DocsPreviewEntry,
} from "../views/DocsViews";
import { componentForPage } from "./docs-page-records";
import type { DocsPageContext } from "./docs-page-types";
import { byOrderThenUid, parseDefault, text } from "./docs-page-utils";

/**
 * @description Builds the live-preview record for a page's component.
 * @summary Falls back to a placeholder entry when the page has no component
 * and includes the backing source file for the "view source" link. Otherwise selects the first
 * non-Storybook preview for the component (ordered by {@link byOrderThenUid}), loads its sorted
 * input properties and events, and maps them through {@link previewEntry}.
 * @param {DocsPageContext} ctx - Page context providing the docs database and queries.
 * @param {DocPageModel} page - the page whose preview is built.
 * @returns {Promise<DocsPreviewEntry>} the preview payload.
 * @function previewFor
 * @category UI
 * @memberOf module:docaf
 */
export async function previewFor(
  ctx: DocsPageContext,
  page: DocPageModel
): Promise<DocsPreviewEntry> {
  const component = await componentForPage(ctx, page);
  if (!component)
    return {
      uid: `preview:${page.uid}`,
      title: page.title,
      framework: "unknown",
      entry: page.uid,
      kind: "none",
      initialProps: {},
      controls: [],
      events: [],
    };

  const previews = await ctx.database.componentPreviews.select().execute();
  const preview = previews
    .filter(
      (candidate) =>
        candidate.componentUid === component.uid &&
        candidate.kind !== "storybook"
    )
    .sort(byOrderThenUid)[0];
  const properties = (await ctx.database.componentProperties.select().execute())
    .filter((property) => property.componentUid === component.uid)
    .sort(byOrderThenUid);
  const events = (await ctx.database.componentEvents.select().execute()).filter(
    (event) => event.componentUid === component.uid
  );

  return previewEntry(component, preview, properties, events);
}

/**
 * @description Builds the Storybook preview record for a page's component, when one exists.
 * @summary Returns `undefined` when the page has no component or the component has no
 * Storybook-kind preview. Otherwise selects the first Storybook preview (ordered by
 * {@link byOrderThenUid}), loads its sorted input properties and events, and maps them through
 * {@link previewEntry}.
 * @param {DocsPageContext} ctx - Page context providing the docs database and queries.
 * @param {DocPageModel} page - The page whose Storybook preview is built.
 * @returns {Promise<DocsPreviewEntry | undefined>} The Storybook preview payload, or `undefined`.
 * @function storybookFor
 * @category UI
 * @memberOf module:docaf
 */
export async function storybookFor(
  ctx: DocsPageContext,
  page: DocPageModel
): Promise<DocsPreviewEntry | undefined> {
  const component = await componentForPage(ctx, page);
  if (!component) return undefined;
  const previews = await ctx.database.componentPreviews.select().execute();
  const preview = previews
    .filter(
      (candidate) =>
        candidate.componentUid === component.uid &&
        candidate.kind === "storybook"
    )
    .sort(byOrderThenUid)[0];
  if (!preview) return undefined;
  const properties = (await ctx.database.componentProperties.select().execute())
    .filter((property) => property.componentUid === component.uid)
    .sort(byOrderThenUid);
  const events = (await ctx.database.componentEvents.select().execute()).filter(
    (event) => event.componentUid === component.uid
  );
  return previewEntry(component, preview, properties, events);
}

/**
 * @description Builds a placeholder preview entry for pages without a Storybook preview.
 * @summary Returns a `kind: "none"` entry keyed by `storybook:<page uid>` with the page title,
 * unknown framework, empty initial props, controls, and events, so the Storybook view can render
 * an empty state.
 * @param {DocPageModel} page - The page whose placeholder is built.
 * @returns {DocsPreviewEntry} The placeholder preview entry.
 * @function storybookPlaceholder
 * @category UI
 * @memberOf module:docaf
 */
export function storybookPlaceholder(page: DocPageModel): DocsPreviewEntry {
  return {
    uid: `storybook:${page.uid}`,
    title: page.title,
    framework: "unknown",
    entry: page.uid,
    kind: "none",
    initialProps: {},
    controls: [],
    events: [],
  };
}

/**
 * @description Maps a component and its preview metadata into a renderer-neutral preview entry.
 * @summary Builds one control per input property, deriving each initial value from the preview's
 * `inputDefaults` when present or by parsing the property's textual default with
 * {@link parseDefault}; collects defined control values into `initialProps`; and returns a
 * {@link DocsPreviewEntry} carrying the preview's uid/title/framework/entry/kind, event names,
 * Storybook metadata, iframe URL, and the component's source file. Falls back to component-level
 * values when no preview record is supplied.
 * @param {DocComponentModel} component - The documented component.
 * @param {DocComponentPreviewModel | undefined} preview - The selected preview record, if any.
 * @param {DocComponentPropertyModel[]} properties - Ordered input properties of the component.
 * @param {DocComponentEventModel[]} events - Output events of the component.
 * @returns {DocsPreviewEntry} The renderer-neutral preview entry.
 * @function previewEntry
 * @category UI
 * @memberOf module:docaf
 */
export function previewEntry(
  component: DocComponentModel,
  preview: DocComponentPreviewModel | undefined,
  properties: DocComponentPropertyModel[],
  events: DocComponentEventModel[]
): DocsPreviewEntry {
  const defaults =
    (preview?.inputDefaults as Record<string, unknown> | undefined) ?? {};
  const controls: DocsPreviewControlEntry[] = properties.map((property) => ({
    name: property.name,
    alias: property.alias,
    kind: "input",
    typeText: property.typeText,
    required: property.required,
    optional: property.optional,
    defaultValue: property.defaultValue,
    description: property.description,
    value:
      property.name in defaults
        ? defaults[property.name]
        : parseDefault(property.defaultValue),
  }));
  const initialProps: Record<string, unknown> = {};
  for (const control of controls)
    if (control.value !== undefined) initialProps[control.name] = control.value;
  return {
    uid: preview?.uid ?? `preview:${component.uid}`,
    title: text(preview?.name) ?? `${component.name} preview`,
    framework: preview?.framework ?? component.framework,
    entry: preview?.entry ?? component.uid,
    kind: preview?.kind ?? "none",
    initialProps,
    controls,
    events: events.map((event) => event.name),
    storybookFile: preview?.storybookFile,
    storybookExport: preview?.storybookExport,
    iframeUrl: preview?.iframeUrl,
    sourceFile: component.sourceFile,
  };
}
