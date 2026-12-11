import {
  Component,
  EnvironmentInjector,
  OnDestroy,
  Type,
  effect,
  inject,
  input,
  reflectComponentType,
  signal,
  viewChild,
  ViewContainerRef,
} from "@angular/core";
import { Model as DecafModel } from "@decaf-ts/decorator-validation";
import type { ModelConstructor } from "@decaf-ts/decorator-validation";
import {
  ModelRendererComponent,
  NgxRenderingEngine,
} from "@decaf-ts/for-angular";
import type { PanelContribution } from "@decaf-ts/ui-decorators/plugin";
import type { DocsSlotContext } from "./context";

const PANEL_WIDTHS: Record<string, string> = {
  sm: "16rem",
  md: "20rem",
  lg: "24rem",
};

/**
 * @description Renders one third-party docs panel behind an error boundary.
 * @summary Resolves a parcel contribution to an Angular standalone component or
 * a Decaf decorated model and mounts it through `NgxRenderingEngine` into its
 * own view container. A failing panel is contained: the slot keeps rendering the
 * other panels and the failing panel shows an accessible fallback. The panel
 * receives its contribution `props` merged with the documented `props.context`
 * (`route`, `pageUid`, `pageKind`, `slot`). Width, weight, layer, z, and position
 * from the contribution are applied to the panel host where the docs layout
 * permits. Built-in default panels never use this component; they render the
 * slot's existing template unchanged.
 * @component DocsContributionComponent
 * @story ./docs-contribution.stories.ts
 * @story-export Default
 * @example
 * <docs-contribution [contribution]="panelContribution"></docs-contribution>
 * @category Plugins
 * @memberOf module:docaf
 */
@Component({
  selector: "docs-contribution",
  standalone: true,
  template: `
    <ng-container #host></ng-container>
    @if (state() === "failed") {
      <p class="docs-contribution-failed" role="alert">
        This panel could not be rendered.
      </p>
    }
  `,
  host: {
    "[attr.data-contribution-id]": "contribution().id",
    "[attr.data-plugin-id]": 'contribution().pluginId ?? ""',
    "[attr.data-layer]": 'contribution().layer ?? "content"',
    "[attr.aria-label]": "ariaLabel",
    "[style.width]": "widthStyle",
    "[style.flex]": "flex",
    "[style.flex-grow]": "flexGrow",
    "[style.z-index]": "zIndex",
    "[style.position]": "positionStyle",
    "[style.top]": "topStyle",
    "[style.right]": "rightStyle",
    "[style.bottom]": "bottomStyle",
    "[style.left]": "leftStyle",
  },
})
export class DocsContributionComponent implements OnDestroy {
  private readonly injector = inject(EnvironmentInjector);
  private readonly host = viewChild("host", { read: ViewContainerRef });

  /** Contribution metadata to mount. */
  readonly contribution = input.required<PanelContribution>();

  /** Optional pre-resolved constructor. */
  readonly component = input<Type<unknown> | undefined>(undefined);

  /** Slot context forwarded to the panel as `props.context` and `context`. */
  readonly context = input<DocsSlotContext | undefined>(undefined);

  /** Rendering state shown by the fallback template. */
  readonly state = signal<"ready" | "failed">("ready");

  private readonly renderEffect = effect(() => {
    const host = this.host();
    const contribution = this.contribution();
    const component = this.component();
    if (!host || !contribution) return;
    this.render(host, contribution, component);
  });

  ngOnDestroy(): void {
    this.host()?.clear();
  }

  get ariaLabel(): string | null {
    return this.contribution().title ?? this.contribution().id ?? null;
  }

  get widthStyle(): string | null {
    const width = this.contribution().width;
    if (!width) return null;
    return PANEL_WIDTHS[width] ?? width;
  }

  get flex(): string | null {
    return this.contribution().width ? "0 0 auto" : null;
  }

  get flexGrow(): string | null {
    const weight = this.contribution().weight;
    return typeof weight === "number" ? String(weight) : null;
  }

  get zIndex(): string | null {
    const z = this.contribution().z;
    if (typeof z === "number") return String(z);
    const layer = this.contribution().layer;
    if (layer === "over") return "20";
    if (layer === "under") return "0";
    return null;
  }

  get positionStyle(): string | null {
    return this.contribution().position ? "absolute" : null;
  }

  get topStyle(): string | null {
    return this.offset("top");
  }

  get rightStyle(): string | null {
    return this.offset("right");
  }

  get bottomStyle(): string | null {
    return this.offset("bottom");
  }

  get leftStyle(): string | null {
    return this.offset("left");
  }

  private offset(side: "top" | "right" | "bottom" | "left"): string | null {
    const value = this.contribution().position?.[side];
    return typeof value === "number" ? `${value}px` : null;
  }

  private render(
    host: ViewContainerRef,
    contribution: PanelContribution,
    component?: Type<unknown>
  ): void {
    host.clear();
    this.state.set("ready");
    if (!component) {
      this.state.set("failed");
      return;
    }
    try {
      if (isModelConstructor(component)) {
        this.renderModel(host, component, contribution);
      } else {
        this.renderComponent(host, component, contribution);
      }
    } catch {
      host.clear();
      this.state.set("failed");
    }
  }

  private renderModel(
    host: ViewContainerRef,
    constructor: ModelConstructor<DecafModel>,
    contribution: PanelContribution
  ): void {
    const props = this.panelProps(contribution);
    let instance: DecafModel;
    try {
      instance = new constructor(props);
    } catch {
      instance = new constructor();
    }
    const metadata = reflectComponentType(ModelRendererComponent);
    if (!metadata) throw new Error("Model renderer metadata unavailable");
    NgxRenderingEngine.createComponent(
      ModelRendererComponent,
      { model: instance },
      this.injector,
      metadata,
      host
    );
  }

  private renderComponent(
    host: ViewContainerRef,
    component: Type<unknown>,
    contribution: PanelContribution
  ): void {
    const metadata = reflectComponentType(component);
    if (!metadata) {
      throw new Error(
        `Panel "${contribution.id}" resolved to a class without Angular component metadata`
      );
    }
    NgxRenderingEngine.createComponent(
      component,
      this.panelProps(contribution),
      this.injector,
      metadata,
      host
    );
  }

  private panelProps(
    contribution: PanelContribution
  ): Record<string, unknown> {
    const context = this.context();
    return {
      ...(contribution.props ?? {}),
      ...(context ? { context } : {}),
    };
  }
}

function isModelConstructor(
  constructor: Type<unknown>
): constructor is ModelConstructor<DecafModel> {
  return (
    typeof constructor === "function" &&
    (constructor as { prototype?: object }).prototype instanceof DecafModel
  );
}
