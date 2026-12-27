import path from "node:path";
import type ts from "typescript";
import type {
  ConvertedDeclaration,
  DocletEmitter,
  DocsSourceContext,
} from "../../types";
import type { DocletModel } from "../../../models";
import { convertFileStatements } from "./type-converter/node-kinds/convert-file";
import { TypeConverterState } from "./type-converter/state";

export {
  appendComment,
  convertMembers,
  convertParams,
  fillMethodComment,
  getCommentAsString,
  getDescriptionAsString,
  parseJsDocTags,
} from "./type-converter/comments";
export { getName, getTypeName } from "./type-converter/names";

/**
 * @description Options accepted by the {@link TypeConverter}.
 * @summary Configures the package name assigned to converted doclets, whether
 * type texts are rendered with the legacy BetterDocs heuristic (`betterdocs`)
 * or through the shared TypeScript checker (`native`), and whether symbols
 * without JSDoc comments are still emitted.
 * @interface TypeConverterOptions
 * @memberOf module:docaf
 */
export interface TypeConverterOptions {
  /**
   * Package name recorded on every converted declaration.
   */
  packageName: string;
  /**
   * Type rendering mode; defaults to `betterdocs`.
   */
  typeMode?: "betterdocs" | "native";
  /**
   * When true, undocumented symbols are emitted as well; defaults to false.
   */
  includeUndocumented?: boolean;
}

/**
 * @description Ported BetterDocs TypeScript converter.
 * @summary One instance is shared by every source file of a build, and feeds one emitter
 * (`DecafModelWriter` in production, plus `BetterDocsCompatibilityWriter` in parity runs).
 * The facade keeps its public surface while delegating state, AST helpers, type text
 * rendering, declaration/member conversion, and synthetic comment generation to the internal
 * modules under `type-converter/`, and re-exporting the public comment and name helpers.
 * @class TypeConverter
 * @param {DocletEmitter} emitter - The writer receiving emitted declarations and members.
 * @param {TypeConverterOptions} options - Package name, type mode, and documentation filter.
 * @example
 * const converter = new TypeConverter(emitter, { packageName: "my-package" });
 * const doclets = converter.convertFile(context);
 */
export class TypeConverter {
  /** Shared conversion state holding configuration, the emitter, and lookup maps. */
  private readonly state: TypeConverterState;

  /**
   * @description Creates a converter bound to one emitter and option set.
   * @summary Initializes the shared {@link TypeConverterState} with the emitter and options; no
   * source file is converted until {@link TypeConverter.convertFile} is called.
   * @param {DocletEmitter} emitter - The writer receiving emitted declarations and members.
   * @param {TypeConverterOptions} options - Package name, type mode, and documentation filter.
   */
  constructor(emitter: DocletEmitter, options: TypeConverterOptions) {
    this.state = new TypeConverterState(emitter, options);
  }

  /**
   * @description Returns the most recently converted top-level declaration.
   * @summary Reflects the last declaration stored by the state while converting statements of
   * the current file; returns `undefined` before any declaration is converted.
   * @returns {ConvertedDeclaration | undefined} The last converted declaration, or `undefined`.
   */
  getDeclaration(): ConvertedDeclaration | undefined {
    return this.state.lastDeclaration;
  }

  /**
   * @description Returns the map from declaration longnames to their TypeScript declarations.
   * @summary Exposes the state's lookup map so callers can resolve the AST declaration backing
   * a converted longname.
   * @returns {Map<string, ts.Declaration>} Map of longname to the originating declaration node.
   */
  getDeclarations(): Map<string, ts.Declaration> {
    return this.state.declarationByLongname;
  }

  /**
   * @description Converts every eligible top-level statement of a source file into doclets.
   * @summary Delegates to {@link convertFileStatements}, which walks the source file's
   * statements, skips undocumented declarations unless `includeUndocumented` is enabled, emits
   * classes, interfaces, functions, type aliases, enums, modules, and documented barrel export
   * containers through the configured emitter, and updates the shared state's last declaration
   * and longname map.
   * @param {DocsSourceContext} context - The source file, its resolved module, and the type
   * checker/source context used during conversion.
   * @returns {DocletModel[]} The emitted doclet models in source order.
   */
  convertFile(context: DocsSourceContext): DocletModel[] {
    return convertFileStatements(this.state, context);
  }
}

/**
 * @description Returns the base name of a source file path.
 * @summary Thin wrapper around `path.basename`, used to derive the file name
 * component of source records from a full file path.
 * @param {string} filename - The file path to reduce.
 * @returns {string} The last path segment of the given filename.
 * @function baseName
 * @memberOf module:docaf
 */
export function baseName(filename: string): string {
  return path.basename(filename);
}
