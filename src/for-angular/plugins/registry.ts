import { Injectable, InjectionToken, type Type, inject, signal } from "@angular/core";
import type {
  LocaleNamespaceContribution,
  PageContribution,
  PanelContribution,
  ThemeContribution,
} from "@decaf-ts/ui-decorators/plugin";
import { DocsPageContextService, type DocsSlotContext } from "./context";
import {
  comparePanels,
  defaultPanelContributions,
  isDefaultPanel,
  selectPanelContributions,
} from "./slots";

export { comparePanels };

/**
 * @description Minimal panel catalog shape consumed by the Angular registry.
 * @summary The build writes a fuller `plugins.json`; D3 only needs the panel
 * contributions to merge with the built-in default bundle. D4 provides the
 * generated catalog under {@link DOCS_PLUGIN_CATALOG}.
 * @interface DocsPanelCatalog
 * @category Plugins
 * @memberOf module:docaf
 */
export interface DocsPanelCatalog {
  panels?: PanelContribution[];
}

/**
 * @description Map of component names to renderable constructors.
 * @summary Keys are either a plain contribution `component` name or a namespaced
 * `<pluginId>:<name>` key, matching how the generated build-time plugin registry exports plugin
 * symbols. Values are Angular components or Decaf models resolved by the registry.
 * @typedef {Record<string, Type<unknown>>} DocsPanelComponentRegistry
 * @category Plugins
 * @memberOf module:docaf
 */
export type DocsPanelComponentRegistry = Record<string, Type<unknown>>;

/**
 * @description Bundle of plugin contributions provided to the Angular runtime.
 * @summary Groups the build-time plugin catalog by contribution kind - panel, page, theme, and
 * locale contributions plus a {@link DocsPanelComponentRegistry} of renderable constructors - and
 * optionally carries an explicit {@link DocsPanelCatalog}. The Angular build target generates
 * this object from the allowlisted plugins and provides it under {@link DOCS_ANGULAR_PLUGINS};
 * the default factories of {@link DOCS_PLUGIN_CATALOG} and {@link DOCS_PLUGIN_COMPONENTS} read
 * their values from it.
 * @interface DocsAngularPlugins
 * @category Plugins
 * @memberOf module:docaf
 */
export interface DocsAngularPlugins {
  panels?: PanelContribution[];
  pages?: PageContribution[];
  theme?: ThemeContribution[];
  locales?: LocaleNamespaceContribution[];
  components?: DocsPanelComponentRegistry;
  catalog?: DocsPanelCatalog;
}

/**
 * @description Injection token carrying the Angular plugin contribution bundle.
 * @summary Holds a {@link DocsAngularPlugins} value; the generated application provides the
 * build-time registry here. Its default factory returns an empty bundle so consumers still work
 * when no plugins are configured. {@link DOCS_PLUGIN_CATALOG} and
 * {@link DOCS_PLUGIN_COMPONENTS} derive their values from this token.
 * @const DOCS_ANGULAR_PLUGINS
 * @category Plugins
 * @memberOf module:docaf
 */
export const DOCS_ANGULAR_PLUGINS = new InjectionToken<DocsAngularPlugins>(
  "DOCS_ANGULAR_PLUGINS",
  { factory: () => ({}) }
);

/**
 * @description Injection token exposing the panel catalog to the registry.
 * @summary Defaults to a catalog read from {@link DOCS_ANGULAR_PLUGINS}: it uses the bundle's
 * `panels` list, falling back to the nested `catalog.panels` when the top-level list is absent,
 * and to an empty list otherwise. {@link DocsPluginRegistry} injects it to merge catalog panels
 * with the built-in defaults and any local registrations.
 * @const DOCS_PLUGIN_CATALOG
 * @category Plugins
 * @memberOf module:docaf
 */
export const DOCS_PLUGIN_CATALOG = new InjectionToken<DocsPanelCatalog>(
  "DOCS_PLUGIN_CATALOG",
  {
    factory: () => {
      const plugins = inject(DOCS_ANGULAR_PLUGINS);
      return { panels: plugins.panels ?? plugins.catalog?.panels ?? [] };
    },
  }
);

/**
 * @description Injection token exposing the plugin component registry to the registry.
 * @summary Defaults to the `components` map of {@link DOCS_ANGULAR_PLUGINS}, or an empty map when
 * none are provided. {@link DocsPluginRegistry} reads it to resolve a contribution's `component`
 * name - first by `<pluginId>:<name>`, then by plain `<name>` - to an Angular component or Decaf
 * model constructor.
 * @const DOCS_PLUGIN_COMPONENTS
 * @category Plugins
 * @memberOf module:docaf
 */
export const DOCS_PLUGIN_COMPONENTS =
  new InjectionToken<DocsPanelComponentRegistry>("DOCS_PLUGIN_COMPONENTS", {
    factory: () => inject(DOCS_ANGULAR_PLUGINS).components ?? {},
  });

/**
 * @description A panel resolved for a slot.
 * @summary Pairs the contribution metadata with whether it is docaf's built-in
 * default (which renders the slot's existing template) and the resolved Angular
 * component for third-party panels.
 * @interface ResolvedDocsPanel
 * @category Plugins
 * @memberOf module:docaf
 */
export interface ResolvedDocsPanel {
  contribution: PanelContribution;
  builtin: boolean;
  component?: Type<unknown>;
}

interface LocalPanel {
  contribution: PanelContribution;
  component?: Type<unknown>;
}

function panelKey(contribution: PanelContribution): string {
  return `${contribution.kind}:${contribution.id}`;
}

/**
 * @description Angular-side docs plugin registry for panel slots.
 * @summary Merges docaf's built-in default bundle (`pluginId
 * "@decaf-ts/docaf"`, stable ids equal to the slot) with the build-time plugin
 * catalog and any locally registered panels. For a slot it applies E2 `scope`
 * (routes/kinds/tags), resolves E1 `replaces` against a same-slot panel, then
 * orders by `order` → `weight` → id. Built-in defaults render the slot's existing
 * template unchanged; third-party panels resolve to an Angular component or
 * Decaf model and mount behind an error boundary.
 * @class DocsPluginRegistry
 * @category Plugins
 * @memberOf module:docaf
 */
@Injectable({ providedIn: "root" })
export class DocsPluginRegistry {
  private readonly catalog = inject(DOCS_PLUGIN_CATALOG);
  private readonly components = inject(DOCS_PLUGIN_COMPONENTS);
  private readonly pageContext = inject(DocsPageContextService);
  private readonly localState = signal<LocalPanel[]>([]);

  /** Monotonic revision bumped whenever local panels change. */
  readonly revision = signal(0);

  private readonly builtins = defaultPanelContributions();

  /** Every contribution known to the registry (built-in, catalog, local). */
  allPanels(): PanelContribution[] {
    return [
      ...this.builtins,
      ...(this.catalog?.panels ?? []),
      ...this.localState().map((entry) => entry.contribution),
    ];
  }

  /**
   * @description Registers a local panel and its optional component.
   * @param {PanelContribution} contribution - the panel contribution.
   * @param {Type<unknown>} [component] - the Angular component or Decaf model
   * class to render for non-built-in panels.
   * @returns {() => void} an idempotent disposer.
   */
  register(contribution: PanelContribution, component?: Type<unknown>): () => void {
    const entry: LocalPanel = { contribution, component };
    this.localState.update((current) => [
      ...current.filter(
        (item) => panelKey(item.contribution) !== panelKey(contribution)
      ),
      entry,
    ]);
    this.revision.update((value) => value + 1);
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      this.localState.update((current) =>
        current.filter(
          (item) =>
            !(
              panelKey(item.contribution) === panelKey(entry.contribution) &&
              item.contribution === entry.contribution
            )
        )
      );
      this.revision.update((value) => value + 1);
    };
  }

  /**
   * @description Registers an Angular component for a catalog panel name.
   * @param {string} name - the contribution `component` name.
   * @param {Type<unknown>} component - the component constructor.
   * @param {string} [pluginId] - optional plugin id for a namespaced lookup.
   * @returns {() => void} an idempotent disposer.
   */
  registerComponent(
    name: string,
    component: Type<unknown>,
    pluginId?: string
  ): () => void {
    const registry = this.components;
    const keys = pluginId ? [`${pluginId}:${name}`, name] : [name];
    for (const key of keys) registry[key] = component;
    this.revision.update((value) => value + 1);
    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      for (const key of keys) {
        if (registry[key] === component) delete registry[key];
      }
      this.revision.update((value) => value + 1);
    };
  }

  /**
   * @description Resolves the ordered panels a slot outlet must render.
   * @summary Merges the page context with the outlet context, then delegates to
   * {@link selectPanelContributions} for E2 scope, E1 replacement, de-duping,
   * and ordering.
   * @param {string} slot - the outlet's slot key.
   * @param {DocsSlotContext} [context] - the outlet context; the page context
   * service supplies route/pageUid/pageKind when the explicit context omits them.
   * @returns {ResolvedDocsPanel[]} the ordered, resolved panels.
   */
  panelsForSlot(slot: string, context?: DocsSlotContext): ResolvedDocsPanel[] {
    const page = this.pageContext.value();
    const merged: DocsSlotContext = {
      slot,
      route: context?.route ?? page.route,
      pageUid: context?.pageUid ?? page.pageUid,
      pageKind: context?.pageKind ?? page.pageKind,
      tags: context?.tags ?? page.tags,
      block: context?.block,
      children: context?.children,
    };
    return selectPanelContributions(this.allPanels(), slot, merged).map(
      (contribution) => ({
        contribution,
        builtin: isDefaultPanel(contribution),
        component: this.resolve(contribution),
      })
    );
  }

  /**
   * @description Resolves a contribution to a component constructor.
   * @summary Local registrations win, then the injected component registry by
   * `pluginId:name` or plain `name`.
   * @param {PanelContribution} contribution - the panel contribution.
   * @returns {Type<unknown> | undefined} the resolved constructor, if any.
   */
  resolve(contribution: PanelContribution): Type<unknown> | undefined {
    const local = this.localState().find(
      (entry) =>
        entry.contribution === contribution ||
        panelKey(entry.contribution) === panelKey(contribution)
    );
    if (local?.component) return local.component;
    const name = contribution.component;
    if (!name) return undefined;
    const pluginId = contribution.pluginId;
    return (
      (pluginId ? this.components[`${pluginId}:${name}`] : undefined) ??
      this.components[name]
    );
  }
}
