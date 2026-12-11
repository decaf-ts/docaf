import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import type { DocletModel, DocTagModel } from "../../models";
import type { GeneratedDocsStore } from "../store";
import { GeneratedDocsStore as Store } from "../store";
import type {
  ComponentExtractor,
  DecafDocsPlugin,
  DocsSourceContext,
} from "../types";
import { DocsBuildError, DocsDiagnostics } from "../diagnostics";
import { CategoryPlugin } from "../betterdocs/CategoryPlugin";
import { ImportTypePlugin } from "../betterdocs/ImportTypePlugin";
import { LoadPlugin } from "../betterdocs/LoadPlugin";
import { TypeScriptPlugin } from "../betterdocs/typescript/TypeScriptPlugin";
import { AngularComponentExtractor } from "../extractors/AngularComponentExtractor";
import {
  DEFAULT_GENERATOR_REGISTRATIONS,
  createDocsGeneratorContext,
  instantiateGeneratorPlugins,
  type DocsGeneratorRegistration,
  type OrderedDocsPlugin,
} from "../generator";
import { commonDirectory } from "../paths";

/**
 * @description Options for running the documentation plugin pipeline.
 * @summary Configures the project identity stamped onto emitted doclets, the
 * root file names (files or directories) documented by the build, optional
 * compiler options merged over sensible defaults, extra plugins and component
 * extractors, the `@load` allowed roots, type rendering mode, whether
 * undocumented symbols are emitted, and whether BetterDocs compatibility
 * capture is enabled.
 */
export interface DocsPipelineOptions {
  project: { name: string; version: string };
  rootNames: readonly string[];
  compilerOptions?: ts.CompilerOptions;
  plugins?: readonly DecafDocsPlugin[];
  /**
   * Generator plugin registrations to instantiate and run in the pipeline.
   *
   * When `undefined`, {@link DEFAULT_GENERATOR_REGISTRATIONS} is used, enabling the built-in
   * component (order 200) and Storybook (order 300) generators. An empty array disables generator
   * plugins entirely. Otherwise the supplied registrations replace the defaults and each runs at
   * its own `order` among the pipeline's built-in plugins.
   */
  generatorPlugins?: readonly DocsGeneratorRegistration[];
  componentExtractors?: readonly ComponentExtractor[];
  allowedRoots?: readonly string[];
  typeMode?: "betterdocs" | "native";
  includeUndocumented?: boolean;
  compatibility?: boolean;
  storybookUrl?: string;
  storybookOrigins?: readonly string[];
  /** Storybook `file#Export` to story-id map forwarded to the Storybook generator, when configured. */
  storybookIdMap?: Readonly<Record<string, string>>;
}

/**
 * @description Output of a successful pipeline run.
 * @summary Exposes the filled `GeneratedDocsStore` (also queried for the
 * final doclet list), the collected diagnostics (guaranteed error-free after a
 * successful run), the shared `ts.Program`, and the TypeScript plugin whose
 * converter holds the longname-to-declaration mapping.
 */
export interface DocsPipelineResult {
  store: GeneratedDocsStore;
  doclets: DocletModel[];
  diagnostics: DocsDiagnostics;
  program: ts.Program;
  typeScript: TypeScriptPlugin;
}

const DEFAULT_COMPILER_OPTIONS: ts.CompilerOptions = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  experimentalDecorators: true,
  emitDecoratorMetadata: true,
  skipLibCheck: true,
  strict: false,
  noEmit: true,
  allowJs: true,
  jsx: ts.JsxEmit.Preserve,
  types: [],
};

function collectFiles(rootNames: readonly string[]): string[] {
  const files: string[] = [];
  for (const rootName of rootNames) {
    const resolved = path.resolve(rootName);
    if (!fs.existsSync(resolved))
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCAF_SOURCE_MISSING",
          message: `Documented source does not exist: ${rootName}`,
        },
      ]);
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(resolved, { withFileTypes: true })) {
        const child = path.join(resolved, entry.name);
        if (entry.isDirectory()) files.push(...collectFiles([child]));
        else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts"))
          files.push(child);
      }
    } else if (/\.tsx?$/.test(path.basename(resolved))) {
      files.push(resolved);
    }
  }
  return [...new Set(files)].sort();
}


function syntacticDiagnostics(
  program: ts.Program,
  diagnostics: DocsDiagnostics
): void {
  for (const diagnostic of program.getSyntacticDiagnostics()) {
    const message = ts.flattenDiagnosticMessageText(
      diagnostic.messageText,
      "\n"
    );
    const location =
      diagnostic.file && diagnostic.start !== undefined
        ? (() => {
            const position =
              diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start!);
            return {
              fileName: diagnostic.file.fileName,
              line: position.line + 1,
              column: position.character + 1,
            };
          })()
        : undefined;
    diagnostics.error(
      `DOCAF_TS_${diagnostic.code}`,
      message,
      location
    );
  }
}

/**
 * @description The plugin lifecycle pipeline that parses sources into doclets.
 * @summary A single `ts.Program` and `ts.TypeChecker` are shared by every source and every plugin
 * for the whole build. A run collects the source files, builds the program, assembles one ordered
 * plugin list, and drives the `beforeParse`, `newDoclet`, and `afterParse` hooks. Generator
 * plugins are instantiated from {@link DocsPipelineOptions.generatorPlugins} (or the default
 * registrations) and interleaved with the built-in category, import-type, and load plugins by
 * `order`.
 * @param {DocsPipelineOptions} options - The project, roots, compiler options, plugins, generator registrations, and behavior switches for the run.
 * @class DocsPipeline
 * @example
 * ```ts
 * const pipeline = new DocsPipeline({
 *   project: { name: "acme", version: "1.0.0" },
 *   rootNames: ["src"],
 * });
 * const { store, doclets } = await pipeline.run();
 * ```
 */
export class DocsPipeline {
  private readonly options: DocsPipelineOptions;

  constructor(options: DocsPipelineOptions) {
    this.options = options;
  }

  /**
   * @description Runs the documentation pipeline for the configured roots.
   * @summary Collects and type-checks the source files, then assembles one ordered plugin list and
   * drives every lifecycle hook. Ordering is by ascending `order`:
   * - `100` {@link CategoryPlugin}
   * - generator registrations at their own `order` (built-in component `200`, Storybook `300`)
   * - `400` {@link ImportTypePlugin}
   * - `500` {@link LoadPlugin}
   * - `10000` plus each extra `plugins` entry's index
   *
   * When {@link DocsPipelineOptions.generatorPlugins} is `undefined`, the built-in
   * {@link DEFAULT_GENERATOR_REGISTRATIONS} are used; an empty array disables generator plugins.
   * `beforeParse` runs per source, `newDoclet` per emitted doclet, and `afterParse` once over the
   * whole project. Any error diagnostic aborts with a {@link DocsBuildError}.
   * @returns {Promise<DocsPipelineResult>} The filled store, emitted doclets, diagnostics, program, and TypeScript plugin.
   * @throws {DocsBuildError} When sources are missing, none match, syntactic diagnostics report errors, or a plugin emits an error diagnostic.
   * @mermaid
   * sequenceDiagram
   *   autonumber
   *   %%{init: {"theme":"base","themeVariables":{"primaryColor":"#e8eefc","primaryTextColor":"#1f2a44","primaryBorderColor":"#8aa4d6","lineColor":"#8aa4d6","actorBkg":"#e8eefc","actorBorder":"#8aa4d6","actorTextColor":"#1f2a44","activationBkgColor":"#dbe6fb","activationBorderColor":"#8aa4d6"}}}%%
   *   participant Caller
   *   participant Pipeline as DocsPipeline
   *   participant Gen as instantiateGeneratorPlugins
   *   participant Plugins as Ordered plugins
   *   Caller->>Pipeline: run()
   *   activate Pipeline
   *   Pipeline->>Pipeline: collect files, create Program
   *   Pipeline->>Gen: generatorPlugins ?? defaults
   *   activate Gen
   *   Gen-->>Pipeline: OrderedDocsPlugin[]
   *   deactivate Gen
   *   Pipeline->>Plugins: sort by order
   *   activate Plugins
   *   Plugins-->>Pipeline: beforeParse / newDoclet / afterParse
   *   deactivate Plugins
   *   Pipeline-->>Caller: DocsPipelineResult
   *   deactivate Pipeline
   */
  async run(): Promise<DocsPipelineResult> {
    const diagnostics = new DocsDiagnostics();
    const store = new Store();
    const files = collectFiles(this.options.rootNames);
    if (!files.length)
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCAF_NO_SOURCES",
          message: "No TypeScript sources matched the documented roots",
        },
      ]);
    const program = ts.createProgram(files, {
      ...DEFAULT_COMPILER_OPTIONS,
      ...(this.options.compilerOptions ?? {}),
    });
    const checker = program.getTypeChecker();
    syntacticDiagnostics(program, diagnostics);

    const resolveTags = (doclet: DocletModel): readonly DocTagModel[] =>
      store
        .get<DocTagModel>("tags")
        .filter((tag) => tag.ownerUid === doclet.uid);

    const typeMode =
      this.options.typeMode ??
      (this.options.compatibility ? "betterdocs" : "native");
    const typeScript = new TypeScriptPlugin({
      packageName: this.options.project.name,
      store,
      typeMode,
      includeUndocumented: this.options.includeUndocumented,
      compatibility: this.options.compatibility,
    });

    const extractors: ComponentExtractor[] = [
      ...(this.options.componentExtractors ?? []),
      new AngularComponentExtractor(),
    ];

    const allowedRoots = this.options.allowedRoots
      ? [...this.options.allowedRoots]
      : [commonDirectory(files)];

    const generatorContext = createDocsGeneratorContext({
      project: this.options.project,
      store,
      resolveTags,
      componentExtractors: extractors,
      allowedRoots,
      storybookUrl: this.options.storybookUrl,
      storybookAllowedOrigins: this.options.storybookOrigins,
      storybookIdMap: this.options.storybookIdMap,
    });
    const generatorPlugins = instantiateGeneratorPlugins(
      this.options.generatorPlugins ?? DEFAULT_GENERATOR_REGISTRATIONS,
      generatorContext
    );
    const orderedPlugins: OrderedDocsPlugin[] = [
      { order: 100, plugin: new CategoryPlugin(resolveTags) },
      { order: 400, plugin: new ImportTypePlugin({
        mode: typeMode === "betterdocs" ? "compat" : "native",
      }) },
      { order: 500, plugin: new LoadPlugin({ allowedRoots, resolveTags }) },
      ...generatorPlugins,
      ...(this.options.plugins ?? []).map((plugin, index) => ({
        order: 10000 + index,
        plugin,
      })),
    ];
    orderedPlugins.sort((left, right) => left.order - right.order);
    const plugins: DecafDocsPlugin[] = orderedPlugins.map(
      (entry) => entry.plugin
    );

    const contexts: DocsSourceContext[] = files.map((filename) => {
      const sourceFile =
        program.getSourceFile(filename) ??
        ts.createSourceFile(
          filename,
          fs.readFileSync(filename, "utf8"),
          ts.ScriptTarget.Latest,
          true
        );
      return {
        filename,
        source: sourceFile.getFullText(),
        sourceFile,
        program,
        checker,
        rootNames: files,
        diagnostics,
        declarations: typeScript.declarations(),
      };
    });

    for (const context of contexts) {
      for (const plugin of plugins) {
        if (plugin.beforeParse) await plugin.beforeParse(context);
      }
      if (context.source !== context.sourceFile.getFullText()) {
        context.sourceFile = ts.createSourceFile(
          context.filename,
          context.source,
          ts.ScriptTarget.Latest,
          true
        );
      }
    }

    const doclets: DocletModel[] = [];
    for (const context of contexts) {
      const extracted = typeScript.extract(context);
      doclets.push(...extracted);
      context.declarations = typeScript.declarations();
      for (const doclet of extracted) {
        for (const plugin of plugins) {
          if (plugin.newDoclet) await plugin.newDoclet(doclet, context);
        }
      }
    }

    const projectContext = {
      doclets: store.get<DocletModel>("doclets"),
      declarations: typeScript.declarations(),
      diagnostics,
      rootNames: files,
    };
    for (const plugin of plugins) {
      if (plugin.afterParse) await plugin.afterParse(projectContext);
    }

    if (diagnostics.hasErrors) throw new DocsBuildError(diagnostics.all);

    return {
      store,
      doclets: store.get<DocletModel>("doclets"),
      diagnostics,
      program,
      typeScript,
    };
  }
}
