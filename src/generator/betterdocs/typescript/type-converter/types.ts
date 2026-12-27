import ts from "typescript";
import type { ConvertedProperty, DocsSourceContext } from "../../../types";
import { getDescriptionAsString } from "./comments";
import { getName, getTypeName } from "./names";

/**
 * @description Collects the documented properties of a TypeScript type node.
 * @summary Recursively walks array types (`T[]` and `Array<T>`), unions, and type literal
 * members, emitting one {@link ConvertedProperty} per member with its dotted name (inheriting
 * the parent name), type text (using the native checker when `native` is enabled, otherwise the
 * legacy BetterDocs type name), optionality, and resolved description. Nested type literal
 * members are labeled `object` while their own members are collected recursively.
 * @param {ts.TypeNode | undefined} type - The type node to inspect; returns an empty array when
 * undefined.
 * @param {string} source - The full source text used for name and legacy type extraction.
 * @param {DocsSourceContext} context - The source context carrying the type checker.
 * @param {boolean} native - When true, render type text natively rather than with the legacy
 * heuristic.
 * @param {string | null} parentName - Dotted prefix for nested property names; defaults to null.
 * @returns {ConvertedProperty[]} The collected properties in traversal order.
 * @function collectProperties
 * @memberOf module:docaf
 */
export function collectProperties(
  type: ts.TypeNode | undefined,
  source: string,
  context: DocsSourceContext,
  native: boolean,
  parentName: string | null = null
): ConvertedProperty[] {
  if (!type) return [];
  const result: ConvertedProperty[] = [];
  const node = type as ts.TypeNode & {
    types?: ts.NodeArray<ts.TypeNode>;
    typeName?: ts.EntityName;
    typeArguments?: ts.NodeArray<ts.TypeNode>;
    members?: ts.NodeArray<ts.TypeElement>;
    elementType?: ts.TypeNode;
  };
  if (ts.isArrayTypeNode(type) && node.elementType) {
    result.push(
      ...collectProperties(
        node.elementType,
        source,
        context,
        native,
        parentName ? `${parentName}[]` : "[]"
      )
    );
  }
  if (
    node.typeName &&
    ts.isIdentifier(node.typeName) &&
    node.typeName.escapedText === "Array" &&
    node.typeArguments?.length
  ) {
    node.typeArguments.forEach((argument) => {
      result.push(
        ...collectProperties(
          argument,
          source,
          context,
          native,
          parentName ? `${parentName}[]` : ""
        )
      );
    });
  }
  if (node.types?.length) {
    node.types.forEach((candidate) => {
      result.push(
        ...collectProperties(candidate, source, context, native, parentName)
      );
    });
  }
  (node.members || [])
    .filter((member) => ts.isTypeElement(member))
    .forEach((member) => {
      const element = member as ts.TypeElement & {
        name?: ts.Node;
        type?: ts.TypeNode;
        questionToken?: ts.QuestionToken;
        jsDoc?: ts.NodeArray<ts.JSDoc>;
      };
      let name = getName(member, source);
      if (parentName) name = `${parentName}.${name}`;
      const nested = element.type as ts.TypeLiteralNode | undefined;
      const nestedMembers =
        nested && ts.isTypeLiteralNode(nested) ? nested.members : undefined;
      result.push({
        name,
        typeText: nestedMembers?.length
          ? "object"
          : thisTypeText(element.type, source, context, native),
        optional: Boolean(element.questionToken),
        description: getDescriptionAsString(member, source),
      });
      result.push(
        ...collectProperties(element.type, source, context, native, name)
      );
    });
  return result;
}

/**
 * @description Renders a type node's text using either the native or legacy strategy.
 * @summary Returns an empty string for a missing type. In `native` mode it slices the type
 * node's text from the source file; otherwise it delegates to the legacy BetterDocs
 * {@link getTypeName} renderer.
 * @param {ts.TypeNode | undefined} type - The type node to render.
 * @param {string} source - The full source text used for legacy type name extraction.
 * @param {DocsSourceContext} context - The source context providing the source file.
 * @param {boolean} native - When true, use the native source text; otherwise legacy naming.
 * @returns {string} The rendered type text.
 * @function thisTypeText
 * @memberOf module:docaf
 */
export function thisTypeText(
  type: ts.TypeNode | undefined,
  source: string,
  context: DocsSourceContext,
  native: boolean
): string {
  if (!type) return "";
  if (native) return type.getText(context.sourceFile);
  const legacy = getTypeName(type, source);
  return legacy;
}
