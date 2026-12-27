import ts from "typescript";
import type { DocsSourceContext } from "../../../../types";
import { getJsDoc, isSimpleInlineableExpression, modifierTexts } from "../ast";
import {
  appendComment,
  convertMembers,
  convertParams,
  fillMethodComment,
} from "../comments";
import { getName, getTypeName } from "../names";

/**
 * @description Builds the BetterDocs synthetic comment for a top-level declaration.
 * @summary Starts from the declaration's first JSDoc block source slice (returning an empty
 * string when undocumented) and extends it according to the statement shape: functions are
 * completed by {@link fillMethodComment}; type aliases receive `@typedef` tags plus parameter
 * or member lines based on whether they alias a function type, object/intersection type, or a
 * union/simple expression; interfaces receive `@interface` and per-member `@name`/`@optional`/
 * `@type`/`@method` lines; classes receive per-member modifier/type/method/constructor lines and
 * qualified member names; other statements return the raw comment unchanged.
 * @param {ts.Statement} statement - The top-level declaration whose comment is synthesized.
 * @param {DocsSourceContext} context - The source context providing the source text.
 * @returns {string} The synthetic comment text, or an empty string when undocumented.
 * @function syntheticForDeclaration
 * @memberOf module:docaf
 */
export function syntheticForDeclaration(
  statement: ts.Statement,
  context: DocsSourceContext
): string {
  const src = context.source;
  const jsDocNode = getJsDoc(statement)?.[0];
  if (!jsDocNode) return "";
  let comment = src.substring(jsDocNode.pos, jsDocNode.end);
  const name = getName(statement, src);
  if (ts.isFunctionDeclaration(statement))
    return fillMethodComment(comment, statement, src);
  if (ts.isTypeAliasDeclaration(statement)) {
    const alias = statement as ts.TypeAliasDeclaration;
    if (ts.isFunctionTypeNode(alias.type)) {
      comment = appendComment(comment, `@typedef {function} ${name}`);
      return convertParams(comment, alias, src);
    }
    if (ts.isTypeLiteralNode(alias.type)) {
      comment = appendComment(comment, `@typedef {object} ${name}`);
      return convertMembers(comment, alias.type, src);
    }
    if (ts.isIntersectionTypeNode(alias.type)) {
      comment = appendComment(comment, `@typedef {object} ${name}`);
      return convertMembers(comment, alias.type, src);
    }
    if (
      ts.isUnionTypeNode(alias.type) ||
      isSimpleInlineableExpression(alias.type)
    ) {
      const typeName = getTypeName(alias.type, src);
      comment = appendComment(comment, `@typedef {${typeName}} ${name}`);
      return convertMembers(comment, alias.type, src);
    }
  }
  if (ts.isInterfaceDeclaration(statement)) {
    comment = appendComment(comment, `@interface ${name}`);
    statement.members.forEach((member) => {
      const memberJsDoc = getJsDoc(member)?.[0];
      if (!memberJsDoc) return;
      let memberComment = src.substring(memberJsDoc.pos, memberJsDoc.end);
      const memberName = getName(member, src);
      memberComment = appendComment(
        memberComment,
        `@name ${name}#${memberName}`
      );
      if (
        (member as ts.TypeElement & { questionToken?: ts.QuestionToken })
          .questionToken
      )
        memberComment = appendComment(memberComment, "@optional");
      const typeElement = member as ts.TypeElement & { type?: ts.TypeNode };
      if (!typeElement.type && ts.isFunctionLike(member)) {
        memberComment = appendComment(
          memberComment,
          `@type {${getTypeName(member, src)}}`
        );
        memberComment = appendComment(memberComment, "@method");
      } else {
        memberComment = convertMembers(memberComment, typeElement.type, src);
        memberComment = appendComment(
          memberComment,
          `@type {${getTypeName(typeElement.type, src)}}`
        );
      }
      comment += `\n${memberComment}`;
    });
    return comment;
  }
  if (ts.isClassDeclaration(statement)) {
    comment = "";
    const className = name;
    statement.members.forEach((member) => {
      const memberJsDoc = getJsDoc(member)?.[0];
      if (!memberJsDoc) return;
      let memberComment = src.substring(memberJsDoc.pos, memberJsDoc.end);
      const modifiers = modifierTexts(member);
      modifiers.forEach((modifier) => {
        const allowed = ["async", "abstract", "private", "public", "protected"];
        if (allowed.includes(modifier))
          memberComment = appendComment(memberComment, `@${modifier}`);
      });
      const typedMember = member as ts.ClassElement & {
        type?: ts.TypeNode;
      };
      if (typedMember.type && ts.isPropertyDeclaration(member)) {
        memberComment = appendComment(
          memberComment,
          `@type {${getTypeName(typedMember.type, src)}}`
        );
      }
      if (ts.isFunctionLike(member)) {
        memberComment = fillMethodComment(memberComment, member, src);
      }
      if (ts.isConstructorDeclaration(member)) {
        memberComment = appendComment(memberComment, "@constructor");
        memberComment += `\n${className}.prototype.${className}`;
      } else if (modifiers.includes("static")) {
        memberComment += `\n${className}.${getName(member, src)}`;
      } else {
        memberComment += `\n${className}.prototype.${getName(member, src)}`;
      }
      comment += `\n${memberComment}`;
    });
    return comment;
  }
  return comment;
}

/**
 * @description Builds the BetterDocs synthetic comment for one class or interface member.
 * @summary Returns the empty string when the member has no JSDoc. For interface members it
 * appends `@name <Interface>#<member>` and `@optional` when the member is optional. For class
 * members it appends visibility/async/abstract tags, `@type` for typed property declarations,
 * {@link fillMethodComment} output for callable members, and `@constructor` or a qualified
 * `Class.prototype.member` / `Class.member` (static) trailer.
 * @param {ts.ClassDeclaration | ts.InterfaceDeclaration} statement - The owning class or
 * interface declaration.
 * @param {ts.ClassElement | ts.TypeElement} member - The member whose comment is synthesized.
 * @param {DocsSourceContext} context - The source context providing the source text.
 * @returns {string} The synthetic member comment, or an empty string when undocumented.
 * @function syntheticForMember
 * @memberOf module:docaf
 */
export function syntheticForMember(
  statement: ts.ClassDeclaration | ts.InterfaceDeclaration,
  member: ts.ClassElement | ts.TypeElement,
  context: DocsSourceContext
): string {
  const memberJsDoc = getJsDoc(member)?.[0];
  if (!memberJsDoc) return "";
  const src = context.source;
  let memberComment = src.substring(memberJsDoc.pos, memberJsDoc.end);
  const className = getName(statement, src);
  const memberName = getName(member, src);
  if (ts.isInterfaceDeclaration(statement)) {
    memberComment = appendComment(
      memberComment,
      `@name ${className}#${memberName}`
    );
    if (
      (member as ts.TypeElement & { questionToken?: ts.QuestionToken })
        .questionToken
    )
      memberComment = appendComment(memberComment, "@optional");
    return memberComment;
  }
  const modifiers = modifierTexts(member);
  modifiers.forEach((modifier) => {
    const allowed = ["async", "abstract", "private", "public", "protected"];
    if (allowed.includes(modifier))
      memberComment = appendComment(memberComment, `@${modifier}`);
  });
  const typedMember = member as ts.ClassElement & { type?: ts.TypeNode };
  if (typedMember.type && ts.isPropertyDeclaration(member)) {
    memberComment = appendComment(
      memberComment,
      `@type {${getTypeName(typedMember.type, src)}}`
    );
  }
  if (ts.isFunctionLike(member))
    memberComment = fillMethodComment(memberComment, member, src);
  if (ts.isConstructorDeclaration(member)) {
    memberComment = appendComment(memberComment, "@constructor");
    memberComment += `\n${className}.prototype.${className}`;
  } else if (modifiers.includes("static")) {
    memberComment += `\n${className}.${memberName}`;
  } else {
    memberComment += `\n${className}.prototype.${memberName}`;
  }
  return memberComment;
}
