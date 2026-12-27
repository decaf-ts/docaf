import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import type { DocsBuildContext } from "../DocsBuildTarget";
import type { AngularBuildHost } from "./angular-build-host";
import { APP_DIRECTORY } from "./angular-build-utils";
import { writeDataScriptFile, writePageIndexData } from "./angular-build-io";
import { prepareCustomization } from "./angular-customization";
import { ensureDependencies, resolveDependency } from "./angular-dependencies";
import { preparePluginResources } from "./angular-plugins";
import { writePreviewModules } from "./angular-preview-stage";
import { readSnapshot } from "./angular-snapshot";
import { addThemingPage } from "./angular-theming";
import { wireStorybook } from "./angular-storybook";
import { writeProjectFiles } from "./angular-write-stage";

/**
 * @description Runs the preparation phase of the Angular docs target against the output directory.
 * @summary Reads the snapshot, scaffolds the throwaway Angular app (data scripts, i18n, project
 * files, preview registry, dependency linking, Storybook wiring, theming page, customization,
 * and allowlisted plugins) so the build stage can compile it.
 * @class AngularPrepareStage
 * @param {AngularBuildHost} host - Shared host state providing configuration, writes, and
 * snapshot access.
 */
export class AngularPrepareStage {
  /**
   * @description Creates the stage bound to the shared Angular build host.
   * @param {AngularBuildHost} host - Shared host state used for all preparation steps.
   */
  constructor(private readonly host: AngularBuildHost) {}

  /**
   * @description Reads the snapshot and scaffolds the throwaway Angular application.
   * @summary Embeds the docs snapshot in the app's public assets as a single `snapshot.js` data
   * script (no separate `snapshot.json`) and emits the `en.js` i18n data script, both consumed
   * by the file-protocol runtime, writes the app scaffold (angular.json, tsconfig, main.ts, root
   * component, app config, routes, index.html, styles, preview registry with synthetic preview
   * components), copies i18n assets, and links `node_modules` into the scaffold when the project
   * layout allows it. The scaffold lives under `<output>/.docaf-angular-app`. It also wires the
   * project's prebuilt Storybook, injects the Theming reference page, and emits the compact page
   * index and search payloads.
   *
   * When the context carries an allowlisted plugin host, preparation also runs the plugin steps
   * via {@link preparePluginResources}: plugin static assets are copied to
   * `assets/plugins/<pluginId>`, theme stylesheets are registered for the generated
   * `index.html`, locale namespaces are merged into the `en.js` data script, the catalog is
   * written to `assets/plugins/plugins.json`, and a generated `plugin-registry.ts` is staged for
   * {@link writeProjectFiles}.
   * @param {DocsBuildContext} context - The build context to prepare from.
   * @returns {Promise<void>} Resolves when the scaffold is ready for `build`.
   * @throws {DocsBuildError} When the snapshot is missing or invalid, or scaffold files
   * cannot be written.
   */
  async prepare(context: DocsBuildContext): Promise<void> {
    const host = this.host;
    host.snapshot = await readSnapshot(host, context);
    host.pluginHost = context.plugins;
    const appDir = path.join(context.outputDirectory, APP_DIRECTORY);
    const srcDir = path.join(appDir, "src");
    const appSourceDir = path.join(srcDir, "app");
    const previewDirectory = path.join(appSourceDir, "previews");
    await fs.mkdir(previewDirectory, { recursive: true });
    await fs.mkdir(path.join(appDir, "public", "assets", "docs"), {
      recursive: true,
    });
    await fs.mkdir(path.join(appDir, "public", "assets", "i18n"), {
      recursive: true,
    });

    await wireStorybook(host, context, context.outputDirectory);
    addThemingPage(host);
    await writeDataScriptFile(
      path.join(appDir, "public", "assets", "docs", "snapshot.js"),
      "__DOCAF_DOCS_SNAPSHOT__",
      host.snapshot
    );
    await writePageIndexData(host, appDir);
    const requireFromProject = createRequire(
      path.join(context.projectRoot, "package.json")
    );
    const requireFromPackage = createRequire(
      path.join(host.packageRoot, "package.json")
    );
    const forAngularRoot = path.dirname(
      resolveDependency(
        requireFromProject,
        requireFromPackage,
        "@decaf-ts/for-angular"
      )
    );
    await fs.copyFile(
      path.join(forAngularRoot, "assets", "i18n", "en.json"),
      path.join(appDir, "public", "assets", "i18n", "en.json")
    );
    const baseTranslations = JSON.parse(
      await fs.readFile(
        path.join(forAngularRoot, "assets", "i18n", "en.json"),
        "utf8"
      )
    );

    host.customization = await prepareCustomization(host, context, appDir);
    const pluginTranslations = await preparePluginResources(
      host,
      appDir,
      appSourceDir
    );
    await writeDataScriptFile(
      path.join(appDir, "public", "assets", "i18n", "en.js"),
      "__DOCAF_DOCS_I18N__",
      { en: { ...baseTranslations, ...pluginTranslations } }
    );
    await writeProjectFiles(host, context, appDir, srcDir, appSourceDir);
    await writePreviewModules(host, context, appSourceDir, previewDirectory);
    await ensureDependencies(host, appDir);
  }
}
