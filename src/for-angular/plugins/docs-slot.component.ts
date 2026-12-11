import { Component, computed, inject, input } from "@angular/core";
import type { DocsSlotContext } from "./context";
import { DocsPageContextService, mergeSlotContext } from "./context";
import { DocsContributionComponent } from "./docs-contribution.component";
import { DocsPluginRegistry } from "./registry";

/**
 * @description Wrapper slot outlet for contributed docs panels.
 * @summary The component form of the docs slot outlet, analogous to the harness
 * `DecafSlotComponent`: projects the slot's default content (the built-in
 * default panel) and appends every ordered third-party panel for the slot
 * through {@link DocsContributionComponent}. The zero-plugin Angular layouts use
 * the transparent {@link DocsSlot} directive instead so the default DOM is
 * unchanged; hosts that prefer an explicit wrapper (for example a generated
 * D4 plugin page) can use this component.
 * @component DocsSlotComponent
 * @story ./docs-slot.stories.ts
 * @story-export Default
 * @example
 * <docs-slot slot="docs.layout.site"></docs-slot>
 * @category Plugins
 * @memberOf module:docaf
 */
@Component({
  selector: "docs-slot",
  standalone: true,
  imports: [DocsContributionComponent],
  template: `
    <div class="docs-slot" [attr.data-slot]="slot()">
      <ng-content></ng-content>
      @for (panel of panels(); track panel.contribution.id) {
        <docs-contribution
          [contribution]="panel.contribution"
          [component]="panel.component"
          [context]="context()"
        />
      }
    </div>
  `,
})
export class DocsSlotComponent {
  private readonly registry = inject(DocsPluginRegistry);
  private readonly pageContext = inject(DocsPageContextService);

  /** Slot key the outlet mounts. */
  readonly slot = input.required<string>();

  /** Optional explicit slot context; the page context fills missing fields. */
  readonly context = input<DocsSlotContext | undefined>(undefined);

  /** Ordered third-party panels for this slot (the default is projected). */
  readonly panels = computed(() => {
    const merged = mergeSlotContext(this.pageContext.value(), {
      ...(this.context() ?? { slot: this.slot() }),
      slot: this.slot(),
    });
    return this.registry
      .panelsForSlot(this.slot(), merged)
      .filter((panel) => !panel.builtin);
  });
}
