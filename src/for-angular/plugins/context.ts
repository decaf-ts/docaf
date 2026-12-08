import { Injectable, signal } from "@angular/core";
import type { DocsFieldDefinition } from "../components/docs-shared";

/**
 * @description Documented context passed to every mounted docs panel.
 * @summary The plan's `props.context`: `route`, `pageUid`, `pageKind`, and the
 * `slot` key, plus the slot's `block`/`children` so the built-in default panel
 * can render the existing component unchanged. Panels receive this object as
 * `props.context` and as their `context` input, so a third-party panel can
 * decide what to render without a new API field.
 * @interface DocsSlotContext
 * @category Plugins
 * @memberOf module:docaf
 */
export interface DocsSlotContext {
  /** Current route path. */
  route?: string;
  /** UID of the current documentation page. */
  pageUid?: string;
  /** Kind of the current documentation page. */
  pageKind?: string;
  /** The named slot this context belongs to. */
  slot: string;
  /** Optional free-form tags used by E2 `scope.tags`. */
  tags?: string[];
  /** The field definition the slot renders, when it renders a block. */
  block?: DocsFieldDefinition;
  /** Child field definitions, when the slot renders a page layout directly. */
  children?: DocsFieldDefinition[];
}

/**
 * @description Root-scoped carrier for the current page context.
 * @summary `DocsPageHostComponent` publishes the resolved route, page UID, and
 * page kind after each navigation; slot outlets merge these values into the
 * context they pass to panels. Keeping the values in one service lets deeply
 * nested slots receive the same context without threading it through every
 * layout model.
 * @class DocsPageContextService
 * @category Plugins
 * @memberOf module:docaf
 */
@Injectable({ providedIn: "root" })
export class DocsPageContextService {
  private readonly state = signal<Omit<DocsSlotContext, "slot">>({});

  /** Current page context, without a slot key. */
  readonly value = this.state.asReadonly();

  /**
   * @description Publishes the current page context.
   * @param {Omit<DocsSlotContext, "slot">} context - route/page UID/kind/tags.
   * @returns {void}
   */
  set(context: Omit<DocsSlotContext, "slot">): void {
    this.state.set({ ...context });
  }

  /**
   * @description Clears the current page context.
   * @returns {void}
   */
  clear(): void {
    this.state.set({});
  }
}

/**
 * @description Merges explicit slot context over the current page context.
 * @summary Undefined explicit values do not overwrite the page context, so a
 * nested slot only has to provide the values it genuinely knows. The explicit
 * `slot` always wins.
 * @param {Omit<DocsSlotContext, "slot">} base - current page context.
 * @param {DocsSlotContext} explicit - the outlet's explicit context.
 * @returns {DocsSlotContext} the merged context.
 * @function mergeSlotContext
 * @category Plugins
 * @memberOf module:docaf
 */
export function mergeSlotContext(
  base: Omit<DocsSlotContext, "slot">,
  explicit: DocsSlotContext
): DocsSlotContext {
  const merged: DocsSlotContext = {
    slot: explicit.slot,
    route: explicit.route ?? base.route,
    pageUid: explicit.pageUid ?? base.pageUid,
    pageKind: explicit.pageKind ?? base.pageKind,
    tags: explicit.tags ?? base.tags,
  };
  if (explicit.block) merged.block = explicit.block;
  if (explicit.children) merged.children = explicit.children;
  return merged;
}
