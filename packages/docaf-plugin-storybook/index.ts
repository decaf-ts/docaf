/**
 * @description Optional docaf generator plugin that resolves BetterDocs `@story` tags.
 * @summary Exports {@link StorybookGenerator}, a `new-doclet` generator that delegates to docaf's
 * built-in Storybook generator, and the {@link plugin} definition that registers it. Add
 * `@decaf-ts/docaf-plugin-storybook` to the plugin allowlist to load it.
 * @module docaf-plugin-storybook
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
 * @description `new-doclet` generator that applies the built-in Storybook `@story` plugin.
 * @summary Implements the optional Storybook generator plugin. The constructor captures the
 * build's {@link DocsGeneratorContext} and delegates `newDoclet` to `context.builtin.storybook()`,
 * resolving `@story`/`@story-iframe` tags into preview records exactly as the built-in generator
 * does. The `@generator` decorator declares it as contribution `docaf-storybook.generator` in the
 * `new-doclet` phase at order 300 with handler name `"StorybookGenerator"`.
 * @param {DocsGeneratorContext} context - The shared generator context from the docaf build.
 * @class StorybookGenerator
 * @implements {DocsGenerator}
 * @example
 * ```ts
 * const generator = new StorybookGenerator(context);
 * await generator.newDoclet(doclet, source);
 * ```
 */
@generator({
  id: "docaf-storybook.generator",
  phase: "new-doclet",
  handler: "StorybookGenerator",
  order: 300,
})
export class StorybookGenerator implements DocsGenerator {
  /**
   * @description Fixed generator name used for registration and diagnostics.
   * @summary Always `"docaf-storybook"`.
   */
  readonly name = "docaf-storybook";
  private readonly delegate: DocsGenerator;

  constructor(context: DocsGeneratorContext) {
    this.delegate = context.builtin.storybook();
  }

  /**
   * @description Applies the Storybook generator to one emitted doclet.
   * @summary Forwards the doclet and source context to the built-in Storybook plugin, which
   * resolves `@story`/`@story-iframe` tags into preview records in the shared store.
   * @param {DocletModel} doclet - The doclet to inspect for Storybook tags.
   * @param {DocsSourceContext} source - The source file context the doclet came from.
   * @returns {void | Promise<void>} A promise when the built-in Storybook plugin is asynchronous.
   */
  newDoclet(
    doclet: DocletModel,
    source: DocsSourceContext
  ): void | Promise<void> {
    return this.delegate.newDoclet?.(doclet, source);
  }
}

/**
 * @description Plugin definition that registers {@link StorybookGenerator}.
 * @summary A `@decaf-ts/integrations` plugin definition with id `docaf-storybook` whose sole
 * contribution is the `StorybookGenerator` class. Loading this package through docaf's plugin host
 * registers the generator.
 * @const plugin
 * @type {object}
 * @memberOf module:docaf-plugin-storybook
 */
export const plugin = definePlugin({
  id: "docaf-storybook",
  contributions: [StorybookGenerator],
});
