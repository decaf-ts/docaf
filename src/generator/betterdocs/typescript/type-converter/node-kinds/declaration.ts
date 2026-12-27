import ts from "typescript";
import type {
  ConvertedDeclaration,
  DocsSourceContext,
} from "../../../../types";
import {
  accessOf,
  collectExamples,
  decoratorTexts,
  hasTag,
  locationOf,
  memberOfTag,
  modifierTexts,
} from "../ast";
import { getDescriptionAsString, parseJsDocTags } from "../comments";
import { getName } from "../names";
import { collectProperties } from "../types";
import type { TypeConverterState } from "../state";
import { syntheticForDeclaration } from "./synthetic-comments";

/**
 * @description Converts a top-level TypeScript statement into a converted declaration.
 * @summary Extracts the declaration's name, longname (`<packageName>.<name>`), kind,
 * description, modifiers, decorators, source location, examples, and synthesized tags. For
 * function declarations and function type aliases it also converts parameters and return type;
 * for interfaces and non-function type aliases it collects properties; and it records heritage
 * `augments` and `implementsList` entries. Reports `DOCAF_ANONYMOUS_DECLARATION` and returns
 * `undefined` when no name can be derived. Finally generates the synthetic comment via
 * {@link syntheticForDeclaration}.
 * @param {TypeConverterState} state - Shared conversion state (package name, type mode, helpers).
 * @param {ts.Statement} statement - The top-level statement to convert.
 * @param {DocsSourceContext} context - The source context used for names, types, and diagnostics.
 * @param {number} order - Source-order index assigned to the declaration.
 * @param {ConvertedDeclaration["kind"]} kind - The doclet kind to assign (class, interface,
 * function, typedef, enum, module, ...).
 * @returns {ConvertedDeclaration | undefined} The converted declaration, or `undefined` when the
 * statement has no derivable name.
 * @function declarationFromNode
 * @memberOf module:docaf
 */
export function declarationFromNode(
  state: TypeConverterState,
  statement: ts.Statement,
  context: DocsSourceContext,
  order: number,
  kind: ConvertedDeclaration["kind"]
): ConvertedDeclaration | undefined {
  const named = statement as ts.Statement & {
    name?: ts.Identifier;
    typeParameters?: ts.NodeArray<ts.TypeParameterDeclaration>;
    heritageClauses?: ts.NodeArray<ts.HeritageClause>;
  };
  const name = named.name?.text ?? getName(statement, context.source);
  if (!name) {
    context.diagnostics.error(
      "DOCAF_ANONYMOUS_DECLARATION",
      "Anonymous declarations cannot be documented",
      locationOf(statement, context)
    );
    return undefined;
  }
  const modifiers = modifierTexts(statement);
  const description = getDescriptionAsString(statement, context.source).trim();
  const tags = parseJsDocTags(statement, context.source);
  const signature: ts.SignatureDeclarationBase | undefined =
    ts.isFunctionDeclaration(statement)
      ? statement
      : ts.isTypeAliasDeclaration(statement) &&
          ts.isFunctionTypeNode(statement.type)
        ? statement.type
        : undefined;
  const parameters = signature ? state.parametersOf(signature, context) : [];
  const returnType = signature
    ? state.returnTypeText(signature, context)
    : undefined;
  const properties =
    ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)
      ? collectProperties(
          ts.isInterfaceDeclaration(statement) ? undefined : statement.type,
          context.source,
          context,
          state.typeMode === "native"
        )
      : [];
  const heritage = named.heritageClauses ?? [];
  const augments: string[] = [];
  const implementsList: string[] = [];
  for (const clause of heritage) {
    const values = clause.types.map((type) => type.getText());
    if (
      clause.token === ts.SyntaxKind.ExtendsKeyword &&
      ts.isClassDeclaration(statement)
    )
      augments.push(...values);
    else if (clause.token === ts.SyntaxKind.ImplementsKeyword)
      implementsList.push(...values);
    else if (clause.token === ts.SyntaxKind.ExtendsKeyword)
      augments.push(...values);
  }
  const declaration: ConvertedDeclaration = {
    name,
    longname: `${state.packageName}.${name}`,
    kind,
    description,
    classdesc: description,
    access: accessOf(modifiers),
    readonly: modifiers.includes("readonly"),
    abstract: modifiers.includes("abstract"),
    async: modifiers.includes("async"),
    virtual: hasTag(tags, "virtual"),
    deprecated: hasTag(tags, "deprecated"),
    since: memberOfTag(tags, "since")?.value,
    version: memberOfTag(tags, "version")?.value,
    optional: hasTag(tags, "optional"),
    type:
      ts.isTypeAliasDeclaration(statement) &&
      !ts.isFunctionTypeNode(statement.type)
        ? state.typeText(statement.type, context)
        : undefined,
    order,
    exportName: modifiers.includes("export") ? name : name,
    tags: state.synthesizedTags(statement, context, {
      method: ts.isFunctionDeclaration(statement),
      parameterOwner: signature,
      returnType,
      properties,
      modifierNames: modifiers,
    }),
    examples: [],
    parameters,
    properties,
    returnType,
    augments,
    implementsList,
    location: locationOf(statement, context),
    syntheticComment: "",
    modifiers,
    decorators: decoratorTexts(statement),
  };
  declaration.examples = collectExamples(declaration.tags);
  declaration.syntheticComment = syntheticForDeclaration(statement, context);
  return declaration;
}

/**
 * @description Converts a documented barrel/export statement into a container declaration.
 * @summary Reads a `@module` or `@namespace` JSDoc tag from the statement, using the first word
 * of the tag value as the container name; when neither tag is present returns `undefined`. An
 * accompanying `@memberOf` value qualifies the longname under its owner (JSDoc `module:`-style),
 * matching the `@memberOf` references written on the symbols exported through the barrel;
 * otherwise the longname is `module:<name>` for module tags or `<packageName>.<name>` for
 * namespace tags. The `kind` is `"module"` or `"namespace"` accordingly.
 * @param {TypeConverterState} state - Shared conversion state providing the package name.
 * @param {ts.Statement} statement - The export statement carrying the container JSDoc tags.
 * @param {DocsSourceContext} context - The source context used for tags, description, and location.
 * @param {number} order - Source-order index assigned to the container declaration.
 * @returns {ConvertedDeclaration | undefined} The container declaration, or `undefined` when no
 * `@module`/`@namespace` name is present.
 * @function containerFromStatement
 * @memberOf module:docaf
 */
export function containerFromStatement(
  state: TypeConverterState,
  statement: ts.Statement,
  context: DocsSourceContext,
  order: number
): ConvertedDeclaration | undefined {
  const tags = parseJsDocTags(statement, context.source);
  const moduleTag = tags.find((tag) => tag.title === "module");
  const namespaceTag = tags.find((tag) => tag.title === "namespace");
  const containerTag = moduleTag ?? namespaceTag;
  const name = containerTag?.value?.trim().split(/\s+/)[0];
  if (!name) return undefined;
  const memberof = tags.find((tag) => tag.title === "memberOf")?.value?.trim();
  const description = getDescriptionAsString(statement, context.source).trim();
  const declaration: ConvertedDeclaration = {
    name,
    longname: memberof
      ? `${memberof}.${name}`
      : moduleTag
        ? `module:${name}`
        : `${state.packageName}.${name}`,
    kind: moduleTag ? "module" : "namespace",
    description,
    classdesc: description,
    order,
    exportName: name,
    tags: state.synthesizedTags(statement, context, {}),
    examples: collectExamples(tags),
    parameters: [],
    properties: [],
    augments: [],
    implementsList: [],
    location: locationOf(statement, context),
    syntheticComment: "",
    modifiers: [],
    decorators: [],
  };
  return declaration;
}
