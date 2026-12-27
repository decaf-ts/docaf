import ts from "typescript";
import type {
  ConvertedDeclaration,
  ConvertedParameter,
  ConvertedProperty,
  ConvertedTag,
  DocletEmitter,
  DocsSourceContext,
} from "../../../types";
import { getDescriptionAsString, parseJsDocTags } from "./comments";
import { hasTag, nativeTypeText, parameterDefaults } from "./ast";
import { getName, getTypeName } from "./names";

/**
 * @description Shared conversion state for one {@link TypeConverter} instance.
 * @summary Holds the configured package name, type rendering mode, and undocumented-symbol
 * inclusion flag alongside the emitter, the last converted declaration, and the declaration
 * longname lookup map. Also provides helpers that render type and return text, map callable
 * parameters to converted parameters, and synthesize the default tags expected by the
 * BetterDocs doclet contract.
 * @class TypeConverterState
 * @param {DocletEmitter} emitter - The writer receiving emitted declarations and members.
 * @param {{ packageName: string; typeMode?: "betterdocs" | "native"; includeUndocumented?: boolean }} options
 * - Package name, type mode (default `"betterdocs"`), and undocumented inclusion flag (default
 * false).
 */
export class TypeConverterState {
  /** Package name recorded on every converted declaration's longname. */
  readonly packageName: string;
  /** Type rendering strategy: legacy BetterDocs heuristics or native TypeScript text. */
  readonly typeMode: "betterdocs" | "native";
  /** Whether symbols without JSDoc comments are converted as well. */
  readonly includeUndocumented: boolean;
  /** The most recently converted top-level declaration, when one has been converted. */
  lastDeclaration: ConvertedDeclaration | undefined;
  /** Map of declaration longnames to their TypeScript declaration nodes. */
  readonly declarationByLongname = new Map<string, ts.Declaration>();

  /**
   * @description Creates the shared state from an emitter and converter options.
   * @summary Stores the package name, defaults `typeMode` to `"betterdocs"` and
   * `includeUndocumented` to false, and retains the emitter for conversion helpers.
   * @param {DocletEmitter} emitter - The writer receiving emitted declarations and members.
   * @param {{ packageName: string; typeMode?: "betterdocs" | "native"; includeUndocumented?: boolean }} options
   * - Package name, type mode, and undocumented inclusion flag.
   */
  constructor(
    /** The writer receiving emitted declarations and members. */
    readonly emitter: DocletEmitter,
    options: {
      packageName: string;
      typeMode?: "betterdocs" | "native";
      includeUndocumented?: boolean;
    }
  ) {
    this.packageName = options.packageName;
    this.typeMode = options.typeMode ?? "betterdocs";
    this.includeUndocumented = options.includeUndocumented ?? false;
  }

  /**
   * @description Renders a type node's text using the configured type mode.
   * @summary In `native` mode returns the type node's source text, falling back to the type
   * checker for `node` when there is no explicit type; in `betterdocs` mode delegates to the
   * legacy {@link getTypeName} heuristic.
   * @param {ts.TypeNode | undefined} type - The explicit type node, when present.
   * @param {DocsSourceContext} context - The source context carrying source text and checker.
   * @param {ts.Node} [node] - The owner node used for native type-checker fallback.
   * @returns {string} The rendered type text.
   */
  typeText(
    type: ts.TypeNode | undefined,
    context: DocsSourceContext,
    node?: ts.Node
  ): string {
    if (this.typeMode === "native")
      return (
        (type ? type.getText(context.sourceFile) : "") ||
        nativeTypeText(node, context)
      );
    return getTypeName(type, context.source);
  }

  /**
   * @description Renders the return type text of a callable member.
   * @summary Uses the explicit type annotation when present; otherwise falls back to the native
   * type checker in `native` mode and to the empty string in legacy mode.
   * @param {ts.SignatureDeclarationBase} member - The callable whose return type is rendered.
   * @param {DocsSourceContext} context - The source context carrying source text and checker.
   * @returns {string} The rendered return type text, or an empty string when unavailable.
   */
  returnTypeText(
    member: ts.SignatureDeclarationBase,
    context: DocsSourceContext
  ): string {
    if (member.type) return this.typeText(member.type, context, member);
    if (this.typeMode === "native") return nativeTypeText(member, context);
    return "";
  }

  /**
   * @description Maps a callable's parameters into converted parameter records.
   * @summary For each parameter resolves its name, type text, optional (`?` or initializer) and
   * rest flags, default-value expression, and description (parameter JSDoc description falling
   * back to the comment of an attached `@param` tag).
   * @param {ts.SignatureDeclarationBase} member - The callable whose parameters are converted.
   * @param {DocsSourceContext} context - The source context used for names, types, and docs.
   * @returns {ConvertedParameter[]} The converted parameters in declaration order.
   */
  parametersOf(
    member: ts.SignatureDeclarationBase,
    context: DocsSourceContext
  ): ConvertedParameter[] {
    return (member.parameters ?? []).map((parameter) => {
      const name = getName(parameter, context.source);
      const typeText = this.typeText(parameter.type, context, parameter);
      const tag = parseJsDocTags(parameter, context.source).find(
        (candidate) => candidate.title === "param"
      );
      return {
        name,
        typeText,
        optional: Boolean(parameter.questionToken || parameter.initializer),
        rest: Boolean(parameter.dotDotDotToken),
        defaultValue: parameterDefaults(parameter),
        description:
          getDescriptionAsString(parameter, context.source) ||
          tag?.comment ||
          "",
      };
    });
  }

  /**
   * @description Combines parsed JSDoc tags with tags synthesized from the AST contract.
   * @summary Starts from {@link parseJsDocTags} for the node and appends any missing tags the
   * BetterDocs doclet contract expects: `@constructor` for constructors, `@method` for methods,
   * visibility/async/abstract modifier tags, `@param` entries for undocumented callable
   * parameters, a `@return` entry for an undocumented return type, and `@property` entries for
   * undocumented collected properties. Existing tags are preserved and never duplicated.
   * @param {ts.Node} node - The declaration or member whose tags are synthesized.
   * @param {DocsSourceContext} context - The source context used to resolve names, types, and
   * descriptions.
   * @param {{ method?: boolean; parameterOwner?: ts.SignatureDeclarationBase; returnType?: string; properties?: readonly ConvertedProperty[]; modifierNames?: readonly string[]; isConstructor?: boolean }} mode
   * - Contract details describing the node's role, parameters, return type, properties, and
   * modifiers.
   * @returns {ConvertedTag[]} The original tags followed by synthesized tags.
   */
  synthesizedTags(
    node: ts.Node,
    context: DocsSourceContext,
    mode: {
      method?: boolean;
      parameterOwner?: ts.SignatureDeclarationBase;
      returnType?: string;
      properties?: readonly ConvertedProperty[];
      modifierNames?: readonly string[];
      isConstructor?: boolean;
    }
  ): ConvertedTag[] {
    const tags = parseJsDocTags(node, context.source);
    const result = [...tags];
    const add = (tag: ConvertedTag): void => {
      if (!hasTag(result, tag.title)) result.push(tag);
    };
    if (mode.isConstructor) add({ title: "constructor", kind: "constructor" });
    if (mode.method) add({ title: "method", kind: "method" });
    for (const modifier of mode.modifierNames ?? []) {
      if (
        ["async", "abstract", "private", "public", "protected"].includes(
          modifier
        )
      )
        add({ title: modifier, kind: modifier });
    }
    for (const parameter of mode.parameterOwner?.parameters ?? []) {
      const name = getName(parameter, context.source);
      const already = tags.some(
        (tag) =>
          tag.title === "param" &&
          (tag.originalValue === name || (tag.value ?? "").includes(` ${name}`))
      );
      if (already) continue;
      result.push({
        title: "param",
        value: `{${this.typeText(parameter.type, context, parameter)}} ${name}`,
        originalValue: name,
        kind: "param",
        comment: getDescriptionAsString(parameter, context.source),
      });
    }
    if (
      mode.returnType &&
      !hasTag(result, "return") &&
      !hasTag(result, "returns")
    )
      result.push({
        title: "return",
        value: `{${mode.returnType}}`,
        kind: "return",
      });
    for (const property of mode.properties ?? []) {
      const already = tags.some(
        (tag) =>
          tag.title === "property" && (tag.value ?? "").includes(property.name)
      );
      if (already) continue;
      result.push({
        title: "property",
        value: `{${property.typeText}} ${property.name}`,
        originalValue: property.name,
        kind: "property",
        comment: property.description,
      });
    }
    return result;
  }
}
