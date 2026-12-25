import {
  Directive,
  TemplateRef,
  ViewContainerRef,
  effect,
  inject,
  input,
} from "@angular/core";
import {
  DocsPageContextService,
  mergeSlotContext,
  type DocsSlotContext,
} from "./context";
import { DocsContributionComponent } from "./docs-contribution.component";
import { DocsPluginRegistry } from "./registry";

/**
 * @description Slot outlet for `docs-plugin-v1` regions.
 * @summary A structural directive used on `<ng-container>` so the zero-plugin
 * DOM is unchanged: the outlet itself emits no host element. It resolves the
 * ordered panels for `docsSlot.slot` from {@link DocsPluginRegistry} and renders
 * the built-in default panel by embedding the existing template markup (the
 * component the region used before), while third-party panels mount through
 * {@link DocsContributionComponent} with their own error boundary. E1 `replaces`
 * drops the built-in default when a same-slot panel targets its id; E2 `scope`
 * filters panels by route/kind/tag; ordering is `order` → `weight` → id.
 *
 * Usage:
 * ```html
 * <ng-container *docsSlot="docSlot('docs.header', headerBlock)">
 *   <ngx-decaf-renderer [tag]="headerBlock.tag" [globals]="headerBlock" [children]="headerBlock.children ?? []" />
 * </ng-container>
 * ```
 * @directive DocsSlot
 * @category Plugins
 * @memberOf module:docaf
 */
@Directive({
  selector: "[docsSlot]",
  standalone: true,
})
export class DocsSlot {
  private readonly template = inject<TemplateRef<unknown>>(TemplateRef);
  private readonly container = inject(ViewContainerRef);
  private readonly registry = inject(DocsPluginRegistry);
  private readonly pageContext = inject(DocsPageContextService);

  /** The slot key and its context, produced by `DocsBlockBase.docSlot`. */
  readonly config = input.required<DocsSlotContext>({ alias: "docsSlot" });

  private lastKey?: string;

  private readonly renderEffect = effect(() => {
    const explicit = this.config();
    // Track local registrations so late panels re-render the outlet.
    const revision = this.registry.revision();
    const merged = mergeSlotContext(this.pageContext.value(), explicit);
    // The template calls `docSlot(...)` on every change-detection pass, so the
    // explicit context is a fresh object each time. Re-render only when the
    // panel resolution inputs actually change; otherwise clearing and
    // recreating views every pass would drive an infinite change-detection loop.
    const key = [
      merged.slot,
      merged.route ?? "",
      merged.pageUid ?? "",
      merged.pageKind ?? "",
      (merged.tags ?? []).join(","),
      merged.block?.tag ?? "",
      merged.children?.length ?? 0,
      revision,
    ].join("|");
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.render(merged);
  });

  private render(context: DocsSlotContext): void {
    this.container.clear();
    const panels = this.registry.panelsForSlot(context.slot, context);
    if (!panels.length) {
      // Unknown leaf slot: keep the default rendering so no content disappears.
      this.container.createEmbeddedView(this.template, {
        $implicit: context,
        context,
      });
      return;
    }
    for (const panel of panels) {
      if (panel.builtin) {
        this.container.createEmbeddedView(this.template, {
          $implicit: context,
          context,
        });
        continue;
      }
      const reference = this.container.createComponent(
        DocsContributionComponent
      );
      reference.setInput("contribution", panel.contribution);
      reference.setInput("component", panel.component ?? undefined);
      reference.setInput("context", context);
      reference.changeDetectorRef.detectChanges();
    }
  }
}
