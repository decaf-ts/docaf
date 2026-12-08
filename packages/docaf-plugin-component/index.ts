/**
 * @description Optional docaf generator plugin that applies the BetterDocs `@component` extractor.
 * @summary Exports {@link ComponentGenerator}, a `new-doclet` generator that delegates to docaf's
 * built-in component generator, and the {@link plugin} definition that registers it. Add
 * `@decaf-ts/docaf-plugin-component` to the plugin allowlist to load it.
 * @module docaf-plugin-component
 */
import type {
  DocletModel,
  DocsGenerator,
  DocsGeneratorContext,
  DocsSourceContext,
} from "@decaf-ts/docaf";
import { definePlugin } from "@decaf-ts/integrations/plugins/sdk";
import { generator } from "@decaf-ts/ui-decorators/plugin";

/**
 * @description `new-doclet` generator that applies the built-in `@component` extractor.
 * @summary Implements the optional component generator plugin. The constructor captures the
 * build's {@link DocsGeneratorContext} and delegates `newDoclet` to `context.builtin.component()`,
 * producing component records exactly as the built-in generator does. The `@generator` decorator
 * declares it as contribution `docaf-component.generator` in the `new-doclet` phase at order 200
 * with handler name `"ComponentGenerator"`.
 * @param {DocsGeneratorContext} context - The shared generator context from the docaf build.
 * @class ComponentGenerator
 * @implements {DocsGenerator}
 * @example
 * ```ts
 * const generator = new ComponentGenerator(context);
 * await generator.newDoclet(doclet, source);
 * ```
 */
@generator({
  id: "docaf-component.generator",
  phase: "new-doclet",
  handler: "ComponentGenerator",
  order: 200,
})
export class ComponentGenerator implements DocsGenerator {
  /**
   * @description Fixed generator name used for registration and diagnostics.
   * @summary Always `"docaf-component"`.
   */
  readonly name = "docaf-component";
  private readonly delegate: DocsGenerator;

  constructor(context: DocsGeneratorContext) {
    this.delegate = context.builtin.component();
  }

  /**
   * @description Applies the component generator to one emitted doclet.
   * @summary Forwards the doclet and source context to the built-in component plugin, which reads
   * `@component` tags and writes component records into the shared store.
   * @param {DocletModel} doclet - The doclet to inspect for component tags.
   * @param {DocsSourceContext} source - The source file context the doclet came from.
   * @returns {void | Promise<void>} A promise when the built-in component plugin is asynchronous.
   */
  newDoclet(
    doclet: DocletModel,
    source: DocsSourceContext
  ): void | Promise<void> {
    return this.delegate.newDoclet?.(doclet, source);
  }
}

/**
 * @description Plugin definition that registers {@link ComponentGenerator}.
 * @summary A `@decaf-ts/integrations` plugin definition with id `docaf-component` whose sole
 * contribution is the `ComponentGenerator` class. Loading this package through docaf's plugin host
 * registers the generator.
 * @const plugin
 * @type {object}
 * @memberOf module:docaf-plugin-component
 */
export const plugin = definePlugin({
  id: "docaf-component",
  contributions: [ComponentGenerator],
});
