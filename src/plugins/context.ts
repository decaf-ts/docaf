import {
  PLUGIN_API_VERSION,
  type FlowStepContribution,
  type GeneratorContribution,
  type LocaleNamespaceContribution,
  type PageContribution,
  type PanelContribution,
  type PluginContext,
  type PluginContribution,
  type PluginContributionRegistry,
  type PluginDisposable,
  type PluginEventBus,
  type ThemeContribution,
} from "@decaf-ts/integrations/plugins/sdk";
import type { DocsPluginRegistry } from "./registry";
import type { DocsPluginSettings } from "./types";

type Handler = (payload: unknown) => void;

/**
 * @description In-process publish/subscribe bus exposed to plugins.
 * @summary Implements the SDK {@link PluginEventBus} contract with a `Map` of channel name to
 * handler sets. Handlers are invoked synchronously in registration order and can be removed either
 * through the {@link PluginDisposable} returned by {@link DocsPluginEventBus.on} or by passing the
 * same handler to {@link DocsPluginEventBus.off}. The bus carries no payload schema; channel names
 * and payload shapes are conventions agreed by the plugins that use them.
 * @class DocsPluginEventBus
 * @implements {PluginEventBus}
 * @memberOf module:docaf
 */
export class DocsPluginEventBus implements PluginEventBus {
  private readonly handlers = new Map<string, Set<Handler>>();

  /**
   * @description Subscribes a handler to a channel.
   * @summary Adds the handler to the channel's set and returns a disposable that removes it.
   * @param {string} channel - The channel name to subscribe to.
   * @param {function(unknown): void} handler - Callback invoked with each emitted payload.
   * @returns {PluginDisposable} A function that unsubscribes the handler.
   */
  on<T = unknown>(channel: string, handler: (payload: T) => void): PluginDisposable {
    const handlers = this.handlers.get(channel) ?? new Set<Handler>();
    const wrapped = handler as Handler;
    handlers.add(wrapped);
    this.handlers.set(channel, handlers);
    return () => this.off(channel, handler);
  }

  /**
   * @description Removes a previously subscribed handler from a channel.
   * @summary Deletes the handler from the channel's set and drops the channel entirely once it has
   * no handlers left. Removing an unknown handler or channel is a no-op.
   * @param {string} channel - The channel name to unsubscribe from.
   * @param {function(unknown): void} handler - The exact handler reference to remove.
   * @returns {void}
   */
  off<T = unknown>(channel: string, handler: (payload: T) => void): void {
    const handlers = this.handlers.get(channel);
    if (!handlers) return;
    handlers.delete(handler as Handler);
    if (!handlers.size) this.handlers.delete(channel);
  }

  /**
   * @description Emits a payload to every handler subscribed to a channel.
   * @summary Iterates a snapshot of the channel's handler set so handlers may unsubscribe during
   * dispatch. No-op when nothing is subscribed.
   * @param {string} channel - The channel name to emit on.
   * @param {unknown} payload - The value delivered to each handler.
   * @returns {void}
   */
  emit<T = unknown>(channel: string, payload: T): void {
    const handlers = this.handlers.get(channel);
    if (!handlers) return;
    for (const handler of [...handlers]) handler(payload);
  }

  /**
   * @description Removes every handler from every channel.
   * @summary Clears the entire handler map, typically during teardown.
   * @returns {void}
   */
  clear(): void {
    this.handlers.clear();
  }
}

function scopedRegistry(
  registry: DocsPluginRegistry,
  pluginId: string
): PluginContributionRegistry {
  const register = (contribution: PluginContribution) =>
    registry.register(
      contribution.pluginId
        ? contribution
        : { ...contribution, pluginId }
    );
  return {
    register,
    registerPanel: (contribution: PanelContribution) => register(contribution),
    registerPage: (contribution: PageContribution) => register(contribution),
    registerFlowStep: (contribution: FlowStepContribution) =>
      register(contribution),
    registerTheme: (contribution: ThemeContribution) => register(contribution),
    registerLocaleNamespace: (contribution: LocaleNamespaceContribution) =>
      register(contribution),
    registerGenerator: (contribution: GeneratorContribution) =>
      register(contribution),
  };
}

/**
 * @description Runtime context handed to each plugin during setup.
 * @summary Extends the SDK {@link PluginContext} with docaf-specific fields: the resolved plugin
 * settings, the disposables the plugin has registered, and a `dispose` method that unwinds them.
 * The registry exposed through the context is scoped to the owning plugin, so contributions are
 * attributed automatically without plugins setting `pluginId` themselves.
 * @interface DocsPluginContext
 * @extends {PluginContext}
 * @memberOf module:docaf
 */
export interface DocsPluginContext extends PluginContext {
  /** Resolved per-build settings for the owning plugin. */
  readonly settings: DocsPluginSettings;
  /** Disposables registered through {@link DocsPluginContext.effect}, in registration order. */
  readonly effects: readonly PluginDisposable[];
  /** Runs every registered disposable in reverse order and clears services. Idempotent. */
  dispose(): void;
}

/**
 * @description Options for {@link createDocsPluginContext}.
 * @summary Identifies the plugin the context belongs to, the plugin API version it targets, the
 * shared registry contributions are written to, and optional settings and event bus. When `bus` is
 * omitted a fresh {@link DocsPluginEventBus} is created for the plugin.
 * @interface CreateDocsPluginContextOptions
 * @memberOf module:docaf
 */
export interface CreateDocsPluginContextOptions {
  /** Id of the plugin the context is created for; used to scope registrations. */
  pluginId: string;
  /** Plugin API version to advertise; defaults to the SDK `PLUGIN_API_VERSION`. */
  apiVersion?: number;
  /** The shared registry contributions are registered into. */
  registry: DocsPluginRegistry;
  /** Optional resolved per-build settings for the plugin. */
  settings?: DocsPluginSettings;
  /** Optional shared event bus; a dedicated bus is created when omitted. */
  bus?: DocsPluginEventBus;
}

/**
 * @description Creates the scoped runtime context for one plugin.
 * @summary Builds a {@link DocsPluginContext} that wraps the shared registry with a plugin-scoped
 * registration facade, wires the event bus, tracks disposables, and exposes `registerService` and
 * `dispose`. Registering a service after disposal returns a no-op disposable and runs it
 * immediately, so late registrations cannot leak.
 * @param {CreateDocsPluginContextOptions} options - Identity, registry, settings, and bus to use.
 * @returns {DocsPluginContext} A fresh context for the plugin.
 * @function createDocsPluginContext
 * @memberOf module:docaf
 */
export function createDocsPluginContext(
  options: CreateDocsPluginContextOptions
): DocsPluginContext {
  const bus = options.bus ?? new DocsPluginEventBus();
  const effects: PluginDisposable[] = [];
  const services = new Map<string, unknown>();
  let disposed = false;

  const context: DocsPluginContext = {
    pluginId: options.pluginId,
    apiVersion: options.apiVersion ?? PLUGIN_API_VERSION,
    bus,
    registry: scopedRegistry(options.registry, options.pluginId),
    settings: options.settings ?? {},
    get effects() {
      return [...effects];
    },
    effect(dispose: PluginDisposable) {
      if (disposed) {
        dispose();
        return;
      }
      effects.push(dispose);
    },
    registerService<T = unknown>(key: string, service: T): PluginDisposable {
      services.set(key, service);
      const dispose = () => {
        if (services.get(key) === service) services.delete(key);
      };
      context.effect(dispose);
      return dispose;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (let index = effects.length - 1; index >= 0; index -= 1) {
        effects[index]();
      }
      effects.length = 0;
      services.clear();
    },
  };

  return context;
}
