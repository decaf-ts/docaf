import ts from "typescript";
import type {
  ConvertedExample,
  ConvertedTag,
  DocsSourceContext,
  SourceLocation,
} from "../../../types";

/**
 * @description Reads the JSDoc nodes attached to a TypeScript AST node.
 * @summary Uses the compiler's internal `jsDoc` property (not exposed in the public typings) to
 * list the parsed JSDoc blocks attached to `node`, returning `undefined` when none exist.
 * @param {ts.Node} node - The AST node to inspect.
 * @returns {ts.NodeArray<ts.JSDoc> | undefined} The attached JSDoc nodes, or `undefined`.
 * @function getJsDoc
 * @memberOf module:docaf
 */
export function getJsDoc(node: ts.Node): ts.NodeArray<ts.JSDoc> | undefined {
  return (node as unknown as { jsDoc?: ts.NodeArray<ts.JSDoc> }).jsDoc;
}

/**
 * @description Escapes a string for safe interpolation into a regular expression.
 * @summary Replaces every regular-expression metacharacter with its backslash-escaped form.
 * @param {string} value - Raw text to escape.
 * @returns {string} A regular-expression-safe version of `value`.
 * @function escapeRegExp
 * @memberOf module:docaf
 */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * @description Checks whether an expression is simple enough to inline as a printed type.
 * @summary Returns true for string-like literals, numeric literals, and keyword nodes, which
 * are the simple inlineable expressions the converter prints as type names.
 * @param {ts.Node} node - The expression node to classify.
 * @returns {boolean} True when the node is a simple inlineable expression.
 * @function isSimpleInlineableExpression
 * @memberOf module:docaf
 */
export function isSimpleInlineableExpression(node: ts.Node): boolean {
  return (
    ts.isStringLiteralLike(node) ||
    node.kind === ts.SyntaxKind.NumericLiteral ||
    (node.kind >= ts.SyntaxKind.FirstKeyword &&
      node.kind <= ts.SyntaxKind.LastKeyword)
  );
}

/**
 * @description Parses a BetterDocs `@example` value into caption and code parts.
 * @summary Recognizes the `<caption>...</caption>` prefix followed by a newline; when present,
 * splits the caption from the remaining code, otherwise returns the whole value as `code`.
 * @param {string} value - The raw `@example` tag text.
 * @returns {ConvertedExample} The parsed example with optional `caption` and `code`.
 * @function parseExample
 * @memberOf module:docaf
 */
export function parseExample(value: string): ConvertedExample {
  const match = value.match(
    /^\s*<caption>([\s\S]+?)<\/caption>(\s*[\n\r])([\s\S]+)$/i
  );
  if (match) return { caption: match[1], code: match[3] };
  return { code: value };
}

/**
 * @description Extracts the textual comment of a JSDoc tag.
 * @summary Returns the empty string for a missing comment, the string itself for string
 * comments, and the compiler-rendered text for node-array comments (links, code, text parts).
 * @param {ts.JSDocTag} tag - The JSDoc tag whose comment is read.
 * @returns {string} The tag comment text, or an empty string when absent.
 * @function tagComment
 * @memberOf module:docaf
 */
export function tagComment(tag: ts.JSDocTag): string {
  const comment = (tag as ts.JSDocTag & { comment?: unknown }).comment;
  if (comment === undefined) return "";
  if (typeof comment === "string") return comment;
  const rendered = ts.getTextOfJSDocComment(
    comment as ts.NodeArray<ts.JSDocComment>
  );
  return rendered ?? "";
}

/**
 * @description Lists the modifier keywords present on an AST node.
 * @summary Returns the source text of each modifier (for example `export`, `async`,
 * `public`, `readonly`, `static`) when the node can carry modifiers, otherwise an empty array.
 * @param {ts.Node} node - The node whose modifiers are read.
 * @returns {string[]} The modifier texts in source order.
 * @function modifierTexts
 * @memberOf module:docaf
 */
export function modifierTexts(node: ts.Node): string[] {
  const modifiers = ts.canHaveModifiers(node)
    ? (ts.getModifiers(node) ?? [])
    : [];
  return modifiers.map((modifier) => modifier.getText());
}

/**
 * @description Lists the decorator expressions present on an AST node.
 * @summary Returns the expression source text (for example `Input()` or `Component({...})`)
 * for each decorator when the node can carry decorators, otherwise an empty array.
 * @param {ts.Node} node - The node whose decorators are read.
 * @returns {string[]} The decorator expression texts in source order.
 * @function decoratorTexts
 * @memberOf module:docaf
 */
export function decoratorTexts(node: ts.Node): string[] {
  const decorators = ts.canHaveDecorators(node)
    ? (ts.getDecorators(node) ?? [])
    : [];
  return decorators.map((decorator) => decorator.expression.getText());
}

/**
 * @description Finds the first explicit access modifier in a modifier list.
 * @summary Returns `"public"`, `"private"`, or `"protected"` when present, leaving an implicit
 * default to callers when no explicit access modifier is declared.
 * @param {readonly string[]} modifiers - The modifier texts of a declaration or member.
 * @returns {string | undefined} The access modifier text, or `undefined` when none is present.
 * @function accessOf
 * @memberOf module:docaf
 */
export function accessOf(modifiers: readonly string[]): string | undefined {
  return modifiers.find((modifier) =>
    ["public", "private", "protected"].includes(modifier)
  );
}

/**
 * @description Computes the 1-based source location of an AST node.
 * @summary Resolves the node's start position against the source file's line map and returns
 * the file name, line, and column, or `undefined` when the node is missing or synthetic
 * (`pos < 0`).
 * @param {ts.Node} node - The node to locate.
 * @param {DocsSourceContext} context - The source context providing the file and filename.
 * @returns {SourceLocation | undefined} The 1-based location, or `undefined`.
 * @function locationOf
 * @memberOf module:docaf
 */
export function locationOf(
  node: ts.Node,
  context: DocsSourceContext
): SourceLocation | undefined {
  if (!node || node.pos < 0) return undefined;
  const start = node.getStart(context.sourceFile);
  const position = context.sourceFile.getLineAndCharacterOfPosition(start);
  return {
    fileName: context.filename,
    line: position.line + 1,
    column: position.character + 1,
  };
}

/**
 * @description Finds the first converted tag with the given title.
 * @summary Case-sensitive lookup over converted tags, used for tags such as `@since` and
 * `@version` whose value is read directly.
 * @param {readonly ConvertedTag[]} tags - The converted tags to search.
 * @param {string} title - The tag title to match (for example `"since"`).
 * @returns {ConvertedTag | undefined} The matching tag, or `undefined` when absent.
 * @function memberOfTag
 * @memberOf module:docaf
 */
export function memberOfTag(
  tags: readonly ConvertedTag[],
  title: string
): ConvertedTag | undefined {
  return tags.find((tag) => tag.title === title);
}

/**
 * @description Checks whether a converted tag list contains a tag with the given title.
 * @param {readonly ConvertedTag[]} tags - The converted tags to search.
 * @param {string} title - The tag title to match.
 * @returns {boolean} True when at least one tag has the given title.
 * @function hasTag
 * @memberOf module:docaf
 */
export function hasTag(tags: readonly ConvertedTag[], title: string): boolean {
  return tags.some((tag) => tag.title === title);
}

/**
 * @description Collects and parses every `@example` tag into converted examples.
 * @summary Filters the given tags for `@example` and parses each value with
 * {@link parseExample}.
 * @param {readonly ConvertedTag[]} tags - The converted tags to filter.
 * @returns {ConvertedExample[]} The parsed examples in tag order.
 * @function collectExamples
 * @memberOf module:docaf
 */
export function collectExamples(
  tags: readonly ConvertedTag[]
): ConvertedExample[] {
  return tags
    .filter((tag) => tag.title === "example")
    .map((tag) => parseExample(tag.value ?? ""));
}

/**
 * @description Returns a parameter's default-value expression text when declared.
 * @param {ts.ParameterDeclaration} parameter - The parameter declaration to inspect.
 * @returns {string | undefined} The initializer source text, or `undefined`.
 * @function parameterDefaults
 * @memberOf module:docaf
 */
export function parameterDefaults(
  parameter: ts.ParameterDeclaration
): string | undefined {
  return parameter.initializer ? parameter.initializer.getText() : undefined;
}

/**
 * @description Renders a node's type using the native TypeScript type checker.
 * @summary Calls the checker's `typeToString` for the node's type, falling back to the node's
 * own source text when the checker fails. Returns an empty string for a missing node.
 * @param {ts.Node | undefined} node - The node whose type is rendered.
 * @param {DocsSourceContext} context - The source context providing the type checker.
 * @returns {string} The native type text, or an empty string when `node` is undefined.
 * @function nativeTypeText
 * @memberOf module:docaf
 */
export function nativeTypeText(
  node: ts.Node | undefined,
  context: DocsSourceContext
): string {
  if (!node) return "";
  try {
    return context.checker.typeToString(
      context.checker.getTypeAtLocation(node)
    );
  } catch {
    return node.getText(context.sourceFile);
  }
}
