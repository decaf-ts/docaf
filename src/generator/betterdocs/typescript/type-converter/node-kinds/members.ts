import ts from "typescript";
import type {
  ConvertedDeclaration,
  ConvertedMember,
  DocsSourceContext,
} from "../../../../types";
import type { DocletModel } from "../../../../../models";
import {
  accessOf,
  collectExamples,
  decoratorTexts,
  getJsDoc,
  hasTag,
  locationOf,
  modifierTexts,
} from "../ast";
import { getDescriptionAsString } from "../comments";
import { getName } from "../names";
import { collectProperties } from "../types";
import type { TypeConverterState } from "../state";
import { declarationFromNode } from "./declaration";
import { syntheticForMember } from "./synthetic-comments";

/**
 * @description Converts a class or interface member into a converted member record.
 * @summary Derives the member name (forcing `"constructor"` for constructors), classifies it as
 * constructor/function/member, and extracts its description, modifiers, optionality, type text,
 * parameters, return type, properties, default value for initialized properties, decorators,
 * source location, and synthesized tags. Returns `undefined` when the member has no name.
 * @param {TypeConverterState} state - Shared conversion state (type mode and helpers).
 * @param {ConvertedDeclaration} declaration - The owning declaration used to build the member
 * longname.
 * @param {ts.ClassElement | ts.TypeElement} member - The class or type member to convert.
 * @param {DocsSourceContext} context - The source context used for names, types, and docs.
 * @param {number} order - Order index of the member within its owner.
 * @returns {ConvertedMember | undefined} The converted member, or `undefined` when unnamed.
 * @function memberFromNode
 * @memberOf module:docaf
 */
export function memberFromNode(
  state: TypeConverterState,
  declaration: ConvertedDeclaration,
  member: ts.ClassElement | ts.TypeElement,
  context: DocsSourceContext,
  order: number
): ConvertedMember | undefined {
  const nameNode = (member as ts.NamedDeclaration).name;
  const isConstructor = ts.isConstructorDeclaration(member);
  const name = isConstructor
    ? "constructor"
    : nameNode
      ? getName(member, context.source)
      : "";
  if (!name) return undefined;
  const modifiers = modifierTexts(member);
  const isMethod =
    ts.isMethodDeclaration(member) ||
    ts.isMethodSignature(member) ||
    ts.isFunctionLike(member);
  const isCallable =
    ts.isMethodDeclaration(member) ||
    ts.isMethodSignature(member) ||
    ts.isConstructorDeclaration(member);
  const signature = isCallable
    ? (member as ts.SignatureDeclarationBase)
    : undefined;
  const parameters = signature ? state.parametersOf(signature, context) : [];
  const returnType =
    signature && !isConstructor
      ? state.returnTypeText(signature, context)
      : undefined;
  const typed = member as ts.ClassElement & { type?: ts.TypeNode };
  const properties = collectProperties(
    typed.type,
    context.source,
    context,
    state.typeMode === "native"
  );
  const kind: ConvertedMember["kind"] = isConstructor
    ? "constructor"
    : isMethod
      ? "function"
      : "member";
  const tags = state.synthesizedTags(member, context, {
    method: kind === "function",
    parameterOwner: signature,
    returnType,
    properties,
    modifierNames: modifiers,
    isConstructor,
  });
  const typeText = isConstructor
    ? undefined
    : state.typeText(typed.type, context, member);
  return {
    name,
    longname: `${declaration.longname}.${name}`,
    kind,
    description: getDescriptionAsString(member, context.source).trim(),
    access: accessOf(modifiers),
    readonly: modifiers.includes("readonly"),
    abstract: modifiers.includes("abstract"),
    async: modifiers.includes("async"),
    virtual: hasTag(tags, "virtual"),
    static: modifiers.includes("static"),
    optional: Boolean(
      (member as ts.TypeElement & { questionToken?: ts.QuestionToken })
        .questionToken || hasTag(tags, "optional")
    ),
    type: typeText || undefined,
    order,
    tags,
    examples: collectExamples(tags),
    parameters,
    properties,
    returnType,
    defaultValue:
      ts.isPropertyDeclaration(member) && member.initializer
        ? member.initializer.getText(context.sourceFile)
        : undefined,
    location: locationOf(member, context),
    syntheticComment: "",
    modifiers,
    decorators: decoratorTexts(member),
  };
}

/**
 * @description Emits a class or interface and its documented members as doclet models.
 * @summary Converts the declaration with {@link declarationFromNode}, stores it as the state's
 * last declaration, and records its longname-to-node mapping. Emits the owner doclet through the
 * configured emitter, then iterates the members: members without JSDoc are skipped unless
 * `includeUndocumented` is enabled, each converted member gets its synthetic comment from
 * {@link syntheticForMember}, is recorded in the longname map, and is emitted through the
 * emitter. Returns the owner followed by its member doclets.
 * @param {TypeConverterState} state - Shared conversion state and emitter.
 * @param {ts.ClassDeclaration | ts.InterfaceDeclaration} statement - The class or interface node.
 * @param {DocsSourceContext} context - The source context used for conversion and diagnostics.
 * @param {number} order - Source-order index assigned to the owner declaration.
 * @param {"class" | "interface"} kind - The declaration kind being emitted.
 * @returns {DocletModel[]} The emitted owner and member doclet models.
 * @function emitClassOrInterface
 * @memberOf module:docaf
 */
export function emitClassOrInterface(
  state: TypeConverterState,
  statement: ts.ClassDeclaration | ts.InterfaceDeclaration,
  context: DocsSourceContext,
  order: number,
  kind: "class" | "interface"
): DocletModel[] {
  const declaration = declarationFromNode(
    state,
    statement,
    context,
    order,
    kind
  );
  if (!declaration) return [];
  state.lastDeclaration = declaration;
  state.declarationByLongname.set(declaration.longname, statement);
  const owner = state.emitter.emitDeclaration(declaration, context);
  const doclets = [owner];
  let memberOrder = 0;
  for (const member of statement.members) {
    if (!state.includeUndocumented && !getJsDoc(member)?.length) continue;
    const converted = memberFromNode(
      state,
      declaration,
      member,
      context,
      memberOrder
    );
    if (!converted) continue;
    memberOrder += 1;
    converted.syntheticComment = syntheticForMember(statement, member, context);
    state.declarationByLongname.set(converted.longname, member);
    doclets.push(
      state.emitter.emitMember(declaration, converted, owner, context)
    );
  }
  return doclets;
}
