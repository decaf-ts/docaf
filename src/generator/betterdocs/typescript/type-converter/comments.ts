import ts from "typescript";
import type { ConvertedTag } from "../../../types";
import { escapeRegExp, getJsDoc, tagComment } from "./ast";
import { getName, getTypeName } from "./names";

/**
 * @description Appends one or more lines to a JSDoc comment block.
 * @summary BetterDocs' synthetic comment helper, ported from
 * `typescript/type-converter.js` at commit
 * 248ea8f0ed0eaff9eaf568554566f80454ab8cf5. The generated comment text is retained for
 * `BetterDocsCompatibilityWriter` and the parity fixtures, and for the individual helper
 * parity tests required by TDS §5.2. The production path never re-parses the generated
 * comment; the same conversion result feeds `DecafModelWriter` directly.
 * @function appendComment
 * @param {string} commentBlock - The comment block to extend.
 * @param {string} toAppend - The text to append before the comment terminator.
 * @returns {string} The comment block with the appended lines.
 * @memberOf module:docaf
 */
export const appendComment = (commentBlock: string, toAppend: string): string =>
  commentBlock.replace(
    /[\n,\s]*\*\//,
    toAppend
      .split("\n")
      .map((line) => `\n * ${line}`)
      .join("") + "\n */"
  );

/**
 * @description Flattens a node's first JSDoc comment into plain text.
 * @summary Returns the comment of the first JSDoc block attached to the node.
 * String comments are returned as-is; multi-part (node array) comments join
 * their string parts, substituting the raw source slice for empty link/text
 * nodes. Returns an empty string when the node has no JSDoc comment.
 * @param {ts.Node} member - The node carrying the JSDoc comment.
 * @param {string} src - The full source text used as fallback for node parts.
 * @returns {string} The comment text, or an empty string when absent.
 * @function getCommentAsString
 * @memberOf module:docaf
 */
export const getCommentAsString = (member: ts.Node, src: string): string => {
  const jsDoc = getJsDoc(member);
  if (jsDoc && jsDoc[0] && jsDoc[0].comment !== undefined) {
    const comment = jsDoc[0].comment;
    if (Array.isArray(comment)) {
      return comment
        .map((part) =>
          typeof part === "string"
            ? part
            : part.text.length
              ? part.text
              : src.substring(part.pos, part.end)
        )
        .join("");
    }
    return String(comment);
  }
  return "";
};

/**
 * @description Resolves the rendered description of a documented declaration or member.
 * @summary This is the single place where decaf tag-style comments are lifted into a
 * description: pre-tag prose wins when present, otherwise the value of the `@description`
 * tag is used, falling back to `@summary`. Tag-first comments leave
 * `ts.JSDoc.comment` empty, which is why the compiler's comment text alone is not enough.
 * @param {ts.Node} node - The node carrying the JSDoc comment.
 * @param {string} src - The full source text used to flatten comment parts.
 * @returns {string} The resolved description, or an empty string when none exists.
 * @function getDescriptionAsString
 * @memberOf module:docaf
 */
export const getDescriptionAsString = (node: ts.Node, src: string): string => {
  const prose = getCommentAsString(node, src).trim();
  if (prose) return prose;
  const tags = ts.getJSDocTags(node);
  for (const title of ["description", "summary"]) {
    const tag = tags.find(
      (candidate) => candidate.tagName.text.toLowerCase() === title
    );
    if (!tag) continue;
    const value = tagComment(tag).trim();
    if (value) return value;
  }
  return "";
};

/**
 * @description Appends `@param` entries for a callable node's parameters.
 * @summary Walks the parameter declarations of the node (or of its function
 * type annotation) and appends one synthetic `@param {type} name comment` line
 * to the given JSDoc text for each parameter, bracketing optional parameter
 * names with `[` and `]`.
 * @param {string} jsDoc - The comment text to extend; defaults to empty.
 * @param {ts.Node} node - The callable or property carrying the parameters.
 * @param {string} src - The full source text used for name and type extraction.
 * @returns {string} The comment text with the appended `@param` lines.
 * @function convertParams
 * @memberOf module:docaf
 */
export const convertParams = (
  jsDoc = "",
  node: ts.Node,
  src: string
): string => {
  const callable = node as ts.Node & {
    type?: ts.FunctionTypeNode;
    parameters?: ts.NodeArray<ts.ParameterDeclaration>;
  };
  const parameters = callable.type?.parameters || callable.parameters;
  if (!parameters) return jsDoc;
  parameters.forEach((parameter) => {
    let name = getName(parameter, src);
    const comment = getCommentAsString(parameter, src);
    if (parameter.questionToken) name = ["[", name, "]"].join("");
    const type = getTypeName(parameter.type, src);
    jsDoc = appendComment(jsDoc, `@param {${type}} ${name}   ${comment}`);
  });
  return jsDoc;
};

/**
 * @description Appends `@property` entries for the members of an object type.
 * @summary Recursively walks type literals, array element types (both
 * `T[]` and `Array<T>` forms) and union constituents, emitting one synthetic
 * `@property {type} name comment` line per type element. Nested members are
 * prefixed with the dotted parent name, optional members are bracketed, and
 * type literals with nested members are labeled `object`.
 * @param {string} jsDoc - The comment text to extend; defaults to empty.
 * @param {ts.Node | undefined} type - The type node whose members are walked;
 * a falsy value returns the input unchanged.
 * @param {string} src - The full source text used for name and type extraction.
 * @param {string | null} parentName - Dotted prefix for nested member names;
 * defaults to null for top-level members.
 * @returns {string} The comment text with the appended `@property` lines.
 * @function convertMembers
 * @memberOf module:docaf
 */
export const convertMembers = (
  jsDoc = "",
  type: ts.Node | undefined,
  src: string,
  parentName: string | null = null
): string => {
  if (!type) return jsDoc;
  const node = type as ts.TypeNode & {
    types?: ts.NodeArray<ts.TypeNode>;
    typeName?: ts.EntityName;
    typeArguments?: ts.NodeArray<ts.TypeNode>;
    members?: ts.NodeArray<ts.TypeElement>;
    elementType?: ts.TypeNode;
  };
  const typesToCheck: ts.Node[] = [type];
  if (node.types && node.types.length) typesToCheck.push(...node.types);
  typesToCheck.forEach((candidate) => {
    const current = candidate as typeof node;
    if (ts.isArrayTypeNode(candidate) && current.elementType) {
      jsDoc = convertMembers(
        jsDoc,
        current.elementType,
        src,
        parentName ? `${parentName}[]` : "[]"
      );
    }
    if (
      current.typeName &&
      ts.isIdentifier(current.typeName) &&
      current.typeName.escapedText === "Array" &&
      current.typeArguments?.length
    ) {
      current.typeArguments.forEach((subType) => {
        jsDoc = convertMembers(
          jsDoc,
          subType,
          src,
          parentName ? `${parentName}[]` : ""
        );
      });
    }
    (current.members || [])
      .filter((member) => ts.isTypeElement(member))
      .forEach((member) => {
        const element = member as ts.TypeElement & {
          name?: ts.Node;
          type?: ts.TypeNode;
          questionToken?: ts.QuestionToken;
        };
        let name = getName(member, src);
        const comment = getCommentAsString(member, src);
        const members = element.type
          ? (element.type as ts.TypeLiteralNode).members || []
          : [];
        const typeName = members.length
          ? "object"
          : getTypeName(element.type, src);
        if (parentName) name = [parentName, name].join(".");
        const nameToPlace = element.questionToken ? `[${name}]` : name;
        jsDoc = appendComment(
          jsDoc,
          `@property {${typeName}} ${nameToPlace}   ${comment}`
        );
        jsDoc = convertMembers(jsDoc, element.type, src, name);
      });
  });
  return jsDoc;
};

/**
 * @description Completes a member comment with synthetic method tags.
 * @summary Ensures the comment carries `@method`, fills in `@param` lines from
 * the member's parameters when none are present, appends `@property` lines for
 * array return types, and appends a `@return {type}` line when the member has
 * a return type that is not yet documented.
 * @param {string} comment - The member's current comment text.
 * @param {ts.Node} member - The member node carrying parameters and a type.
 * @param {string} src - The full source text used for name and type extraction.
 * @returns {string} The completed comment text.
 * @function fillMethodComment
 * @memberOf module:docaf
 */
export const fillMethodComment = (
  comment: string,
  member: ts.Node,
  src: string
): string => {
  if (!comment.includes("@method")) comment = appendComment(comment, "@method");
  if (!comment.includes("@param"))
    comment = convertParams(comment, member, src);
  const typed = member as ts.Node & { type?: ts.TypeNode };
  if (typed.type && ts.isArrayTypeNode(typed.type))
    comment = convertMembers(comment, typed.type, src);
  if (typed.type && !comment.includes("@return")) {
    const returnType = getTypeName(typed.type, src);
    comment = appendComment(comment, `@return {${returnType}}`);
  }
  return comment;
};

/**
 * @description Converts the JSDoc tags attached to a node into converted tag
 * records.
 * @summary Reads every JSDoc tag reachable from the node via the compiler API
 * and maps it to a `ConvertedTag`: parameter tags keep the parameter name as
 * `originalValue` and build a `@param`-shaped value from type, name and
 * comment; return tags carry the type expression in braces; all other tags use
 * the tag's own comment when present, falling back to the raw text after the
 * tag name. The `source` argument is unused and accepted for signature parity.
 * @param {ts.Node} node - The node whose JSDoc tags are converted.
 * @param {string} [source] - Unused source text kept for API compatibility.
 * @returns {ConvertedTag[]} One converted tag per JSDoc tag, in document order.
 * @memberOf module:docaf
 */
export function parseJsDocTags(node: ts.Node, source?: string): ConvertedTag[] {
  void source;
  const tags = ts.getJSDocTags(node);
  return tags.map((tag) => {
    const title = tag.tagName.text;
    const parameter = tag as ts.JSDocParameterTag;
    if (ts.isJSDocParameterTag(tag)) {
      const name = parameter.name.getText();
      const type = parameter.typeExpression?.type.getText();
      const comment = tagComment(tag);
      return {
        title,
        value: [type ? `{${type}}` : "", name, comment]
          .filter((part) => part.length > 0)
          .join(" "),
        originalValue: name,
        kind: "param",
        comment,
      };
    }
    if (ts.isJSDocReturnTag(tag)) {
      const type = tag.typeExpression?.type.getText();
      return {
        title,
        value: type ? `{${type}}` : "",
        kind: "return",
        comment: tagComment(tag),
      };
    }
    const raw = tag.getText();
    const fallback = raw
      .replace(new RegExp(`^@${escapeRegExp(title)}\\s*`), "")
      .replace(/\*\/\s*$/, "")
      .trim();
    const comment = tagComment(tag);
    const value = comment || fallback;
    return {
      title,
      value,
      originalValue: value,
      kind: title,
      comment,
    };
  });
}
