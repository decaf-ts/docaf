import type { GeneratorPhase } from "@decaf-ts/ui-decorators/plugin";
import type { DocletModel, DocTagModel } from "../models";
import type { GeneratedDocsStore } from "./store";
import type {
  ComponentExtractor,
  DecafDocsPlugin,
  DocsSourceContext,
} from "./types";
import { ComponentPlugin } from "./betterdocs/ComponentPlugin";
import { StorybookPlugin } from "./betterdocs/StorybookPlugin";

/**
 * @description Factories for the built-in generator plugins exposed to custom generators.
 * @summary Gives a generator handler a way to reuse docaf's default behavior instead of
 * reimplementing it: {@link DocsGeneratorBuiltins.component} builds the BetterDocs `@component`
 * extractor plugin and {@link DocsGeneratorBuiltins.storybook} builds the `@story`/Storybook
 * preview plugin, both bound to the requesting generator's runtime context.
 * @interface DocsGeneratorBuiltins
 * @memberOf module:docaf
 */
export interface DocsGeneratorBuiltins {
  /**
   * Builds a fresh built-in component (`@component`) generator plugin bound to this context.
   * @returns {DecafDocsPlugin} A new component plugin instance sharing the context store, extractors, and tag resolver.
   */
  component(): DecafDocsPlugin;
  /**
   * Builds a fresh built-in Storybook (`@story`) generator plugin bound to this context.
   * @returns {DecafDocsPlugin} A new Storybook plugin instance sharing the context store, tag resolver, and Storybook allow-lists.
   */
  storybook(): DecafDocsPlugin;
}

/**
 * @description Runtime context handed to every generator plugin instance at construction.
 * @summary Carries the project identity, the shared {@link GeneratedDocsStore}, the doclet tag
 * resolver, the registered component extractors, the `@load` allowed roots, and the Storybook URL
 * and origin allow-lists, plus the {@link DocsGeneratorBuiltins} factories. A generator reads and
 * writes the same store the pipeline uses, so its contributions are visible to later plugins and
 * to the emitted doclets. The context is created once per build by
 * {@link createDocsGeneratorContext}.
 * @interface DocsGeneratorContext
 * @memberOf module:docaf
 */
export interface DocsGeneratorContext {
  /** Project identity (package name and version) stamped onto emitted doclets. */
  project: { name: string; version: string };
  /** The shared docs store the pipeline fills; generators read and write the same instance. */
  store: GeneratedDocsStore;
  /** Returns the tags owned by a given doclet, used to detect `@component`/`@story` markers. */
  resolveTags: (doclet: DocletModel) => readonly DocTagModel[];
  /** Component extractors available to the built-in component generator. */
  componentExtractors: readonly ComponentExtractor[];
  /** Absolute roots a `@load` reference must resolve inside. */
  allowedRoots: readonly string[];
  /** Base Storybook URL used to normalize story links, when configured. */
  storybookUrl?: string;
  /** Origin allow-list for `@story-iframe` URLs, when configured. */
  storybookAllowedOrigins?: readonly string[];
  /** Storybook `file#Export` to story-id map, when configured. */
  storybookIdMap?: Readonly<Record<string, string>>;
  /** Factories for the built-in component and Storybook generator plugins. */
  builtin: DocsGeneratorBuiltins;
}

/**
 * @description A generator plugin instance.
 * @summary Alias of {@link DecafDocsPlugin} used to type the handlers the generator pipeline
 * instantiates. A generator is constructed with a {@link DocsGeneratorContext} and may implement
 * any subset of `beforeParse`, `newDoclet`, and `afterParse`.
 * @typedef {DecafDocsPlugin} DocsGenerator
 * @memberOf module:docaf
 */
export type DocsGenerator = DecafDocsPlugin;

/**
 * @description Constructor signature for a generator handler class.
 * @summary A constructable class that accepts the shared {@link DocsGeneratorContext} and returns
 * a {@link DocsGenerator}. The plugin host resolves a generator contribution's `handler` name to a
 * class of this shape and instantiates it once per build.
 * @typedef {function(DocsGeneratorContext): DocsGenerator} DocsGeneratorConstructor
 * @memberOf module:docaf
 */
export type DocsGeneratorConstructor = new (
  context: DocsGeneratorContext
) => DocsGenerator;

/**
 * @description Registration of a generator handler with the docs pipeline.
 * @summary Pairs a stable `id`, the owning plugin id, the pipeline `phase` the generator runs in,
 * an optional ordering weight, and the handler constructor to instantiate. Categories and the
 * built-in plugins order themselves around these registrations by `order` (see
 * {@link DocsPipeline}): built-in component/storybook default to 200/300, so a lower `order` runs
 * earlier and a higher one later. The host collects unsorted registrations from loaded plugins and
 * {@link instantiateGeneratorPlugins} turns them into ordered plugins.
 * @interface DocsGeneratorRegistration
 * @memberOf module:docaf
 */
export interface DocsGeneratorRegistration {
  /** Stable registration id, unique within the build (the generator contribution id). */
  id: string;
  /** Id of the plugin that declared this generator, when it did not come from the built-ins. */
  pluginId?: string;
  /** Pipeline phase the generator is restricted to (`before-parse`, `new-doclet`, `after-parse`). */
  phase: GeneratorPhase;
  /** Ordering weight within the pipeline; lower runs first (default: `1000` plus the registration index). */
  order?: number;
  /** Constructable generator class instantiated with the shared {@link DocsGeneratorContext}. */
  handler: DocsGeneratorConstructor;
}

/**
 * @description Generator phase to lifecycle-hook name mapping.
 * @summary Maps each allowed generator `phase` to the {@link DecafDocsPlugin} hook that phase may
 * run: `before-parse` to `beforeParse`, `new-doclet` to `newDoclet`, and `after-parse` to
 * `afterParse`. {@link instantiateGeneratorPlugins} uses it to restrict an instantiated generator
 * to only the hook matching its declared phase, so a generator named after one phase never runs in
 * another.
 * @const GENERATOR_PHASE_HOOKS
 * @type {Object.<string, string>}
 * @memberOf module:docaf
 */
export const GENERATOR_PHASE_HOOKS = {
  "before-parse": "beforeParse",
  "new-doclet": "newDoclet",
  "after-parse": "afterParse",
} as const;

/**
 * @description Options for {@link createDocsGeneratorContext}.
 * @summary Supplies the project identity, shared store, tag resolver, component extractors,
 * allowed roots, and Storybook settings that the resulting {@link DocsGeneratorContext} exposes.
 * Array inputs are copied, so later caller mutations do not affect the created context.
 * @interface CreateDocsGeneratorContextOptions
 * @memberOf module:docaf
 */
export interface CreateDocsGeneratorContextOptions {
  project: { name: string; version: string };
  store: GeneratedDocsStore;
  resolveTags: (doclet: DocletModel) => readonly DocTagModel[];
  componentExtractors: readonly ComponentExtractor[];
  allowedRoots: readonly string[];
  storybookUrl?: string;
  storybookAllowedOrigins?: readonly string[];
  /** Storybook `file#Export` to story-id map forwarded to the built-in Storybook generator. */
  storybookIdMap?: Readonly<Record<string, string>>;
}

/**
 * @description Builds the shared {@link DocsGeneratorContext} for a single docs build.
 * @summary Copies the array inputs, then assembles the context and its lazy
 * {@link DocsGeneratorBuiltins} factories. Each `builtin.component()`/`builtin.storybook()` call
 * creates a new plugin over the same store, tag resolver, and allow-lists, so a custom generator
 * can delegate to the defaults without sharing plugin instances.
 * @function createDocsGeneratorContext
 * @param {CreateDocsGeneratorContextOptions} options - The project, store, resolver, extractors, and Storybook settings to bind.
 * @returns {DocsGeneratorContext} The context handed to every generator handler instance.
 * @example
 * ```ts
 * const context = createDocsGeneratorContext({
 *   project: { name: "acme", version: "1.0.0" },
 *   store,
 *   resolveTags,
 *   componentExtractors: [],
 *   allowedRoots: [process.cwd()],
 * });
 * const storybook = context.builtin.storybook();
 * ```
 * @memberOf module:docaf
 */
export function createDocsGeneratorContext(
  options: CreateDocsGeneratorContextOptions
): DocsGeneratorContext {
  const allowedRoots = [...options.allowedRoots];
  const allowedOrigins = [...(options.storybookAllowedOrigins ?? [])];
  return {
    project: options.project,
    store: options.store,
    resolveTags: options.resolveTags,
    componentExtractors: [...options.componentExtractors],
    allowedRoots,
    storybookUrl: options.storybookUrl,
    storybookAllowedOrigins: allowedOrigins,
    storybookIdMap: options.storybookIdMap,
    builtin: {
      component: () =>
        new ComponentPlugin({
          store: options.store,
          extractors: [...options.componentExtractors],
          resolveTags: options.resolveTags,
        }),
      storybook: () =>
        new StorybookPlugin({
          store: options.store,
          resolveTags: options.resolveTags,
          allowedRoots,
          storybookUrl: options.storybookUrl,
          allowedOrigins,
          storyIdMap: options.storybookIdMap,
        }),
    },
  };
}

type GeneratorHook = "beforeParse" | "newDoclet" | "afterParse";

/**
 * @description Narrows a generator instance to a single lifecycle hook.
 * @summary Returns a {@link DecafDocsPlugin} that forwards only the named `hook` to the generator,
 * preserving the generator's `name`. Any other hook on the generator is dropped, which is how the
 * pipeline enforces that a registration's `phase` is the only phase it runs in.
 * @function restrictToPhase
 * @param {DocsGenerator} generator - The instantiated generator to narrow.
 * @param {GeneratorHook} hook - The single lifecycle hook to expose.
 * @returns {DecafDocsPlugin} A plugin that forwards only `hook`.
 * @memberOf module:docaf
 */
function restrictToPhase(
  generator: DocsGenerator,
  hook: GeneratorHook
): DecafDocsPlugin {
  const name = generator.name ?? "generator";
  switch (hook) {
    case "beforeParse":
      return generator.beforeParse
        ? { name, beforeParse: (source) => generator.beforeParse!(source) }
        : { name };
    case "newDoclet":
      return generator.newDoclet
        ? {
            name,
            newDoclet: (doclet, source) =>
              generator.newDoclet!(doclet, source),
          }
        : { name };
    case "afterParse":
      return generator.afterParse
        ? { name, afterParse: (context) => generator.afterParse!(context) }
        : { name };
    default:
      return { name };
  }
}

/**
 * @description A plugin paired with the ordering weight the pipeline sorts it by.
 * @summary The pipeline merges category, generator, import-type, load, and programmatic plugins
 * into one `OrderedDocsPlugin[]` and sorts ascending by `order` before running hooks, so a smaller
 * `order` runs earlier.
 * @interface OrderedDocsPlugin
 * @memberOf module:docaf
 */
export interface OrderedDocsPlugin {
  /** Sort weight; lower runs earlier in the pipeline. */
  order: number;
  /** The plugin to run at this position. */
  plugin: DecafDocsPlugin;
}

/**
 * @description Instantiates and order-tags every generator registration.
 * @summary Constructs each registration's handler with the shared context, restricts it to the
 * lifecycle hook named by its `phase` (via {@link restrictToPhase}), and assigns an ordering weight
 * equal to `registration.order` or, when absent, `1000` plus the registration index. The result is
 * merged into the pipeline's ordered plugin list, so generator work interleaves with the built-in
 * category/import/load plugins according to `order`.
 * @function instantiateGeneratorPlugins
 * @param {ReadonlyArray<DocsGeneratorRegistration>} registrations - The generator registrations to instantiate, in collection order.
 * @param {DocsGeneratorContext} context - The shared context passed to every handler constructor.
 * @returns {OrderedDocsPlugin[]} One ordered, phase-restricted plugin per registration.
 * @mermaid
 * sequenceDiagram
 *   autonumber
 *   %%{init: {"theme":"base","themeVariables":{"primaryColor":"#e8eefc","primaryTextColor":"#1f2a44","primaryBorderColor":"#8aa4d6","lineColor":"#8aa4d6","actorBkg":"#e8eefc","actorBorder":"#8aa4d6","actorTextColor":"#1f2a44","activationBkgColor":"#dbe6fb","activationBorderColor":"#8aa4d6"}}}%%
 *   participant Host as Plugin host
 *   participant Pipeline as DocsPipeline
 *   participant Factory as instantiateGeneratorPlugins
 *   participant Handler as Generator handler
 *   Host->>Pipeline: DocsGeneratorRegistration[]
 *   activate Pipeline
 *   Pipeline->>Factory: instantiate(registrations, context)
 *   activate Factory
 *   loop each registration
 *     Factory->>Handler: new handler(context)
 *     activate Handler
 *     Handler-->>Factory: DocsGenerator instance
 *     deactivate Handler
 *     Factory->>Factory: restrictToPhase(instance, hook)
 *   end
 *   Factory-->>Pipeline: OrderedDocsPlugin[]
 *   deactivate Factory
 *   Pipeline->>Pipeline: sort by order, then run phase hooks
 *   deactivate Pipeline
 * @memberOf module:docaf
 */
export function instantiateGeneratorPlugins(
  registrations: readonly DocsGeneratorRegistration[],
  context: DocsGeneratorContext
): OrderedDocsPlugin[] {
  return registrations.map((registration, index) => {
    const instance = new registration.handler(context);
    const hook = GENERATOR_PHASE_HOOKS[registration.phase];
    return {
      order: registration.order ?? 1000 + index,
      plugin: restrictToPhase(instance, hook),
    };
  });
}

/**
 * @description Default `new-doclet` generator that applies the built-in `@component` extractor.
 * @summary Delegates to {@link DocsGeneratorBuiltins.component} for the host's default component
 * behavior, so the component generator keeps working when no plugin contributes an override. It is
 * registered by {@link DEFAULT_GENERATOR_REGISTRATIONS} at order 200.
 * @param {DocsGeneratorContext} context - The build context whose `builtin.component()` factory is used.
 * @class BuiltinComponentGenerator
 * @implements {DocsGenerator}
 * @example
 * ```ts
 * const generator = new BuiltinComponentGenerator(context);
 * await generator.newDoclet(doclet, source);
 * ```
 */
export class BuiltinComponentGenerator implements DocsGenerator {
  /**
   * @description Fixed generator name used for registration and diagnostics.
   * @summary Always `"component"`.
   */
  readonly name = "component";
  private readonly inner: DecafDocsPlugin;

  constructor(context: DocsGeneratorContext) {
    this.inner = context.builtin.component();
  }

  /**
   * @description Applies the built-in component generator to one emitted doclet.
   * @summary Forwards the doclet and its source context to the wrapped component plugin, which
   * reads `@component`-style tags and writes component records into the shared store.
   * @param {DocletModel} doclet - The doclet to inspect for component tags.
   * @param {DocsSourceContext} source - The source file context the doclet came from.
   * @returns {void | Promise<void>} A promise when the wrapped plugin is asynchronous.
   */
  newDoclet(
    doclet: DocletModel,
    source: DocsSourceContext
  ): void | Promise<void> {
    return this.inner.newDoclet?.(doclet, source);
  }
}

/**
 * @description Default `new-doclet` generator that applies the built-in Storybook `@story` plugin.
 * @summary Delegates to {@link DocsGeneratorBuiltins.storybook} for the host's default Storybook
 * behavior, resolving `@story`/`@story-iframe` tags into preview records. It is registered by
 * {@link DEFAULT_GENERATOR_REGISTRATIONS} at order 300.
 * @param {DocsGeneratorContext} context - The build context whose `builtin.storybook()` factory is used.
 * @class BuiltinStorybookGenerator
 * @implements {DocsGenerator}
 * @example
 * ```ts
 * const generator = new BuiltinStorybookGenerator(context);
 * await generator.newDoclet(doclet, source);
 * ```
 */
export class BuiltinStorybookGenerator implements DocsGenerator {
  /**
   * @description Fixed generator name used for registration and diagnostics.
   * @summary Always `"storybook"`.
   */
  readonly name = "storybook";
  private readonly inner: DecafDocsPlugin;

  constructor(context: DocsGeneratorContext) {
    this.inner = context.builtin.storybook();
  }

  /**
   * @description Applies the built-in Storybook generator to one emitted doclet.
   * @summary Forwards the doclet and its source context to the wrapped Storybook plugin, which
   * resolves `@story`/`@story-iframe` tags into preview records in the shared store.
   * @param {DocletModel} doclet - The doclet to inspect for Storybook tags.
   * @param {DocsSourceContext} source - The source file context the doclet came from.
   * @returns {void | Promise<void>} A promise when the wrapped plugin is asynchronous.
   */
  newDoclet(
    doclet: DocletModel,
    source: DocsSourceContext
  ): void | Promise<void> {
    return this.inner.newDoclet?.(doclet, source);
  }
}

/**
 * @description Ordering weights for the built-in generator plugins.
 * @summary Positions the default component (`200`) and Storybook (`300`) generators between the
 * category plugin (`100`) and the import-type (`400`) and load (`500`) plugins, so component and
 * story records exist before type/import resolution and `@load` wiring run. Custom registrations
 * choose their own `order` relative to these values.
 * @const BUILTIN_GENERATOR_ORDERS
 * @type {Object.<string, number>}
 * @memberOf module:docaf
 */
export const BUILTIN_GENERATOR_ORDERS = {
  component: 200,
  storybook: 300,
} as const;

/**
 * @description Default generator registrations used when none are supplied.
 * @summary Registers {@link BuiltinComponentGenerator} (id `docaf-component`, order `200`) and
 * {@link BuiltinStorybookGenerator} (id `docaf-storybook`, order `300`), both in the `new-doclet`
 * phase. {@link DocsPipeline} uses this list when `generatorPlugins` is `undefined`; passing an
 * empty array disables generator plugins entirely.
 * @const DEFAULT_GENERATOR_REGISTRATIONS
 * @type {ReadonlyArray<DocsGeneratorRegistration>}
 * @memberOf module:docaf
 */
export const DEFAULT_GENERATOR_REGISTRATIONS: readonly DocsGeneratorRegistration[] =
  [
    {
      id: "docaf-component",
      phase: "new-doclet",
      order: BUILTIN_GENERATOR_ORDERS.component,
      handler: BuiltinComponentGenerator,
    },
    {
      id: "docaf-storybook",
      phase: "new-doclet",
      order: BUILTIN_GENERATOR_ORDERS.storybook,
      handler: BuiltinStorybookGenerator,
    },
  ];
