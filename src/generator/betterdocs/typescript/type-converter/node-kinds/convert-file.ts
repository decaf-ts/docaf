import ts from "typescript";
import type { DocsSourceContext } from "../../../../types";
import type { DocletModel } from "../../../../../models";
import { getJsDoc } from "../ast";
import type { TypeConverterState } from "../state";
import { containerFromStatement, declarationFromNode } from "./declaration";
import { emitClassOrInterface, memberFromNode } from "./members";

/**
 * @description Converts every eligible top-level statement of a source file into doclets.
 * @summary Walks `context.sourceFile.statements` in order, skipping undocumented statements
 * unless `state.includeUndocumented` is enabled. Classes and interfaces emit their members via
 * {@link emitClassOrInterface}; functions, type aliases (as `"typedef"`), enums (including each
 * member as a `"member"` doclet), and module declarations emit through the shared emitter after
 * updating the state's last declaration and longname map; export declarations carrying
 * `@module`/`@namespace` tags emit container declarations via {@link containerFromStatement}.
 * Every emitted declaration increments the source-order counter.
 * @param {TypeConverterState} state - Shared conversion state and emitter.
 * @param {DocsSourceContext} context - The source file context to convert.
 * @returns {DocletModel[]} The emitted doclet models in source order.
 * @function convertFileStatements
 * @memberOf module:docaf
 */
export function convertFileStatements(
  state: TypeConverterState,
  context: DocsSourceContext
): DocletModel[] {
  const doclets: DocletModel[] = [];
  let order = 0;
  for (const statement of context.sourceFile.statements) {
    const documented = Boolean(getJsDoc(statement)?.length);
    if (!documented && !state.includeUndocumented) continue;
    if (ts.isClassDeclaration(statement)) {
      doclets.push(
        ...emitClassOrInterface(state, statement, context, order, "class")
      );
      order += 1;
      continue;
    }
    if (ts.isInterfaceDeclaration(statement)) {
      doclets.push(
        ...emitClassOrInterface(state, statement, context, order, "interface")
      );
      order += 1;
      continue;
    }
    if (ts.isFunctionDeclaration(statement)) {
      const declaration = declarationFromNode(
        state,
        statement,
        context,
        order,
        "function"
      );
      if (!declaration) continue;
      state.lastDeclaration = declaration;
      state.declarationByLongname.set(declaration.longname, statement);
      doclets.push(state.emitter.emitDeclaration(declaration, context));
      order += 1;
      continue;
    }
    if (ts.isTypeAliasDeclaration(statement)) {
      const declaration = declarationFromNode(
        state,
        statement,
        context,
        order,
        "typedef"
      );
      if (!declaration) continue;
      state.lastDeclaration = declaration;
      state.declarationByLongname.set(declaration.longname, statement);
      doclets.push(state.emitter.emitDeclaration(declaration, context));
      order += 1;
      continue;
    }
    if (ts.isEnumDeclaration(statement)) {
      const declaration = declarationFromNode(
        state,
        statement,
        context,
        order,
        "enum"
      );
      if (!declaration) continue;
      state.lastDeclaration = declaration;
      state.declarationByLongname.set(declaration.longname, statement);
      const owner = state.emitter.emitDeclaration(declaration, context);
      doclets.push(owner);
      let memberOrder = 0;
      for (const member of statement.members) {
        const converted = memberFromNode(
          state,
          declaration,
          member as unknown as ts.ClassElement,
          context,
          memberOrder
        );
        if (!converted) continue;
        converted.kind = "member";
        memberOrder += 1;
        state.declarationByLongname.set(converted.longname, member);
        doclets.push(
          state.emitter.emitMember(declaration, converted, owner, context)
        );
      }
      order += 1;
      continue;
    }
    if (ts.isModuleDeclaration(statement)) {
      const declaration = declarationFromNode(
        state,
        statement,
        context,
        order,
        "module"
      );
      if (!declaration) continue;
      state.lastDeclaration = declaration;
      state.declarationByLongname.set(declaration.longname, statement);
      doclets.push(state.emitter.emitDeclaration(declaration, context));
      order += 1;
      continue;
    }
    if (ts.isExportDeclaration(statement)) {
      const container = containerFromStatement(
        state,
        statement,
        context,
        order
      );
      if (!container) continue;
      state.lastDeclaration = container;
      state.declarationByLongname.set(container.longname, statement);
      doclets.push(state.emitter.emitDeclaration(container, context));
      order += 1;
    }
  }
  return doclets;
}
