import ts from "typescript";

/**
 * @description Renders a TypeScript type node into the legacy BetterDocs type
 * label.
 * @summary Returns a short name for the given type node: identifier names with
 * recursively rendered type arguments (`Map<K, V>` style), `function` for
 * function types and function-like nodes, `Array` for array types, a
 * `|`-joined union of the constituent names, `object` for type literals with
 * members, and finally the raw trimmed source slice for anything else.
 * @param {ts.Node | undefined} type - The type node to name; an empty string is
 * returned when undefined.
 * @param {string} src - The full source text used to slice unnamed types.
 * @returns {string} The human-readable type label.
 * @function getTypeName
 * @memberOf module:docaf
 */
export const getTypeName = (type: ts.Node | undefined, src: string): string => {
  if (!type) return "";
  const node = type as ts.TypeNode & {
    typeName?: ts.EntityName;
    typeArguments?: ts.NodeArray<ts.TypeNode>;
    types?: ts.NodeArray<ts.Node>;
    members?: ts.NodeArray<ts.Node>;
  };
  if (node.typeName && ts.isIdentifier(node.typeName)) {
    const typeName = String(node.typeName.escapedText);
    if (node.typeArguments && node.typeArguments.length) {
      const args = node.typeArguments
        .map((subType) => getTypeName(subType, src))
        .join(", ");
      return `${typeName}<${args}>`;
    }
    return typeName;
  }
  if (ts.isFunctionTypeNode(node as ts.TypeNode) || ts.isFunctionLike(node))
    return "function";
  if (ts.isArrayTypeNode(node as ts.TypeNode)) return "Array";
  if (node.types) {
    return node.types.map((subType) => getTypeName(subType, src)).join(" | ");
  }
  if (node.members && node.members.length) return "object";
  return src.substring(node.pos, node.end).trim();
};

/**
 * @description Extracts a display name for a node, mirroring BetterDocs'
 * `getName` helper.
 * @summary Reads the node's `name` identifier when present; otherwise, for
 * callable nodes without a name, renders the parameter list as the name
 * (index signature style). The special `key: string` index-signature name is
 * collapsed to `{...}`. Returns an empty string when neither applies.
 * @param {ts.Node} node - The declaration node whose name is wanted.
 * @param {string} src - The full source text used to slice unnamed callables.
 * @returns {string} The extracted name, or an empty string when none exists.
 * @function getName
 * @memberOf module:docaf
 */
export const getName = (node: ts.Node, src: string): string => {
  const named = node as ts.Node & {
    name?: ts.Identifier | ts.StringLiteral;
    parameters?: ts.NodeArray<ts.ParameterDeclaration>;
  };
  const name =
    (named.name as ts.Identifier | undefined)?.escapedText ??
    (named.parameters
      ? src.substring(named.parameters.pos, named.parameters.end)
      : undefined);
  if (name === "key: string") return "{...}";
  return String(name ?? "");
};
