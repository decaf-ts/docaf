const effects: Array<() => void> = [];

jest.mock("@angular/core", () => {
  const actual = jest.requireActual("@angular/core");

  function makeInput(): any {
    let value: unknown;
    const accessor: any = () => value;
    accessor.set = (next: unknown) => {
      value = next;
    };
    return accessor;
  }

  return {
    ...actual,
    effect: (body: () => void) => {
      effects.push(body);
      return { destroy() {} };
    },
    input: Object.assign(() => makeInput(), {
      required: () => makeInput(),
    }),
    viewChild: () => () => (globalThis as any).__docsHost,
    reflectComponentType: (type: any) => type?.__componentMetadata ?? null,
  };
});

jest.mock("@decaf-ts/for-angular", () => {
  class ModelRendererComponent {}

  class NgxRenderingEngine {
    static calls: unknown[][] = [];

    static createComponent(...args: unknown[]) {
      const component = args[0] as any;
      NgxRenderingEngine.calls.push(args);
      if (component?.__throwOnRender) {
        throw new Error("panel render failed");
      }
      return {};
    }
  }

  return { ModelRendererComponent, NgxRenderingEngine };
});

jest.mock("@decaf-ts/decorator-validation", () => {
  class Model {}
  return { Model };
});

import "@angular/compiler";
import {
  EnvironmentInjector,
  Injector,
  TemplateRef,
  ViewContainerRef,
  runInInjectionContext,
  type Type,
} from "@angular/core";
import type { PanelContribution } from "@decaf-ts/ui-decorators/plugin";
import { NgxRenderingEngine } from "@decaf-ts/for-angular";
import { DocsContributionComponent } from "../../src/for-angular/plugins/docs-contribution.component";
import { DocsSlot } from "../../src/for-angular/plugins/docs-slot.directive";
import {
  DOCS_PLUGIN_CATALOG,
  DOCS_PLUGIN_COMPONENTS,
  DocsPluginRegistry,
} from "../../src/for-angular/plugins/registry";
import { DocsPageContextService } from "../../src/for-angular/plugins/context";

function panel(
  id: string,
  overrides: Partial<PanelContribution> = {}
): PanelContribution {
  return {
    kind: "panel",
    id,
    slot: "docs.header",
    ...overrides,
  } as PanelContribution;
}

function componentClass(name: string) {
  const testClass = class {};
  Object.defineProperty(testClass, "name", { value: name });
  (testClass as any).__componentMetadata = { selector: name };
  return testClass;
}

function resetEffects(): void {
  effects.length = 0;
  (NgxRenderingEngine as any).calls = [];
}

function makeContributionComponent(capture?: { host: any }) {
  const host = capture?.host ?? {
    clear: jest.fn(),
    createComponent: jest.fn(),
  };
  (globalThis as any).__docsHost = host;
  const environment = Injector.create({
    providers: [],
  }) as unknown as EnvironmentInjector;
  const injector = Injector.create({
    providers: [{ provide: EnvironmentInjector, useValue: environment }],
  });
  resetEffects();
  const instance: any = runInInjectionContext(
    injector,
    () => new DocsContributionComponent()
  );
  return { instance, host };
}

describe("DocsContributionComponent", () => {
  it("maps width presets and custom widths to host styles", () => {
    const { instance } = makeContributionComponent();

    instance.contribution.set(panel("p", { width: "sm" }));
    expect(instance.widthStyle).toBe("16rem");
    expect(instance.flex).toBe("0 0 auto");

    instance.contribution.set(panel("p", { width: "md" }));
    expect(instance.widthStyle).toBe("20rem");

    instance.contribution.set(panel("p", { width: "lg" }));
    expect(instance.widthStyle).toBe("24rem");

    instance.contribution.set(panel("p", { width: "14rem" }));
    expect(instance.widthStyle).toBe("14rem");

    instance.contribution.set(panel("p"));
    expect(instance.widthStyle).toBeNull();
    expect(instance.flex).toBeNull();
  });

  it("maps weight to flex-grow and z/layer to z-index", () => {
    const { instance } = makeContributionComponent();

    instance.contribution.set(panel("p", { weight: 3 }));
    expect(instance.flexGrow).toBe("3");

    instance.contribution.set(panel("p"));
    expect(instance.flexGrow).toBeNull();

    instance.contribution.set(panel("p", { z: 7, layer: "under" }));
    expect(instance.zIndex).toBe("7");

    instance.contribution.set(panel("p", { layer: "over" }));
    expect(instance.zIndex).toBe("20");

    instance.contribution.set(panel("p", { layer: "under" }));
    expect(instance.zIndex).toBe("0");

    instance.contribution.set(panel("p", { layer: "content" }));
    expect(instance.zIndex).toBeNull();
  });

  it("maps position offsets to absolute pixel placement", () => {
    const { instance } = makeContributionComponent();

    instance.contribution.set(
      panel("p", { position: { top: 4, right: 8 } })
    );
    expect(instance.positionStyle).toBe("absolute");
    expect(instance.topStyle).toBe("4px");
    expect(instance.rightStyle).toBe("8px");
    expect(instance.bottomStyle).toBeNull();
    expect(instance.leftStyle).toBeNull();

    instance.contribution.set(panel("p"));
    expect(instance.positionStyle).toBeNull();
    expect(instance.topStyle).toBeNull();
  });

  it("passes the merged contribution props and props.context to the panel", () => {
    const { instance } = makeContributionComponent();
    const context = {
      slot: "docs.header",
      route: "/docs/classes/RamAdapter",
      pageUid: "uid",
      pageKind: "class",
    };
    const Panel = componentClass("TestPanel");

    instance.contribution.set(panel("p", { props: { theme: "dark" } }));
    instance.component.set(Panel as Type<unknown>);
    instance.context.set(context);
    effects.forEach((body) => body());

    const calls = (NgxRenderingEngine as any).calls;
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(Panel);
    expect(calls[0][1]).toEqual({ theme: "dark", context });
    expect(calls[0][3]).toEqual((Panel as any).__componentMetadata);
  });

  it("omits props.context when no context is supplied", () => {
    const { instance } = makeContributionComponent();
    const Panel = componentClass("NoContextPanel");

    instance.contribution.set(panel("p", { props: { theme: "dark" } }));
    instance.component.set(Panel as Type<unknown>);
    effects.forEach((body) => body());

    const props = (NgxRenderingEngine as any).calls[0][1];
    expect(props).toEqual({ theme: "dark" });
    expect("context" in props).toBe(false);
  });

  it("fails safely when a panel cannot be resolved", () => {
    const { instance, host } = makeContributionComponent();

    instance.contribution.set(panel("missing"));
    effects.forEach((body) => body());

    expect(host.clear).toHaveBeenCalled();
    expect(instance.state()).toBe("failed");
    expect((NgxRenderingEngine as any).calls).toHaveLength(0);
  });

  it("fails safely when the resolved class is not an Angular component", () => {
    const { instance } = makeContributionComponent();
    const NotAComponent = class {};

    instance.contribution.set(panel("plain"));
    instance.component.set(NotAComponent as Type<unknown>);
    effects.forEach((body) => body());

    expect(instance.state()).toBe("failed");
    expect((NgxRenderingEngine as any).calls).toHaveLength(0);
  });

  it("contains a panel render error without removing sibling panels", () => {
    const { instance, host } = makeContributionComponent();
    const Exploding = componentClass("ExplodingPanel");
    (Exploding as any).__throwOnRender = true;

    instance.contribution.set(panel("exploding", { component: "widget" }));
    instance.component.set(Exploding as Type<unknown>);
    effects.forEach((body) => body());

    expect(host.clear).toHaveBeenCalled();
    expect(instance.state()).toBe("failed");
  });
});

describe("DocsSlot outlet directive", () => {
  function makeOutlet(options: {
    catalog?: PanelContribution[];
    components?: Record<string, Type<unknown>>;
  } = {}) {
    const template = { marker: "default-template" };
    const lastRef: { value?: any } = {};
    const container = {
      clear: jest.fn(),
      createEmbeddedView: jest.fn(() => ({})),
      createComponent: jest.fn(() => {
        const reference = {
          setInput: jest.fn(),
          changeDetectorRef: { detectChanges: jest.fn() },
        };
        lastRef.value = reference;
        return reference;
      }),
    };
    const injector = Injector.create({
      providers: [
        { provide: TemplateRef, useValue: template },
        { provide: ViewContainerRef, useValue: container },
        DocsPageContextService,
        {
          provide: DOCS_PLUGIN_CATALOG,
          useValue: { panels: options.catalog ?? [] },
        },
        {
          provide: DOCS_PLUGIN_COMPONENTS,
          useValue: options.components ?? {},
        },
        DocsPluginRegistry,
      ],
    });
    const registry = injector.get(DocsPluginRegistry);
    const page = injector.get(DocsPageContextService);
    return { injector, registry, page, template, container, lastRef };
  }

  function mount(injector: Injector, context: any) {
    resetEffects();
    const directive: any = runInInjectionContext(
      injector,
      () => new DocsSlot()
    );
    directive.config.set(context);
    effects.forEach((body) => body());
    return directive;
  }

  it("embeds the default template for a zero-plugin slot and adds no host DOM", () => {
    const { injector, template, container } = makeOutlet();
    mount(injector, { slot: "docs.header" });

    expect(container.createEmbeddedView).toHaveBeenCalledTimes(1);
    const [usedTemplate, viewContext] =
      container.createEmbeddedView.mock.calls[0];
    expect(usedTemplate).toBe(template);
    expect(viewContext.context.slot).toBe("docs.header");
    expect(container.createComponent).not.toHaveBeenCalled();
  });

  it("mounts a third-party panel beside the built-in default", () => {
    const Panel = componentClass("HeaderPanel");
    const { injector, template, container, lastRef } = makeOutlet({
      catalog: [
        panel("acme.header", {
          pluginId: "acme",
          order: 1,
          component: "widget",
        }),
      ],
      components: { "acme:widget": Panel as Type<unknown> },
    });

    mount(injector, { slot: "docs.header" });

    expect(container.createEmbeddedView).toHaveBeenCalledTimes(1);
    expect(container.createEmbeddedView.mock.calls[0][0]).toBe(template);
    expect(container.createComponent).toHaveBeenCalledTimes(1);
    expect(lastRef.value.setInput).toHaveBeenCalledWith(
      "contribution",
      expect.objectContaining({ id: "acme.header" })
    );
    expect(lastRef.value.setInput).toHaveBeenCalledWith("component", Panel);
    expect(lastRef.value.setInput).toHaveBeenCalledWith(
      "context",
      expect.objectContaining({ slot: "docs.header" })
    );
  });

  it("drops the built-in default when a same-slot panel replaces it", () => {
    const Panel = componentClass("ReplacementHeader");
    const { injector, container } = makeOutlet({
      catalog: [
        panel("acme.header", {
          pluginId: "acme",
          order: 1,
          replaces: "docs.header",
          component: "widget",
        }),
      ],
      components: { "acme:widget": Panel as Type<unknown> },
    });

    mount(injector, { slot: "docs.header" });

    expect(container.createEmbeddedView).not.toHaveBeenCalled();
    expect(container.createComponent).toHaveBeenCalledTimes(1);
  });

  it("falls back to the default template for an unknown leaf slot", () => {
    const { injector, template, container } = makeOutlet();
    mount(injector, { slot: "docs.leaf.unknown" });

    expect(container.createEmbeddedView).toHaveBeenCalledTimes(1);
    expect(container.createEmbeddedView.mock.calls[0][0]).toBe(template);
    expect(container.createComponent).not.toHaveBeenCalled();
  });

  it("uses the merged page context when resolving scoped panels", () => {
    const Header = componentClass("ScopedHeader");
    const { injector, page, container } = makeOutlet({
      catalog: [
        panel("class.only", {
          pluginId: "acme",
          scope: { kinds: ["class"] },
          component: "widget",
        }),
        panel("component.only", {
          pluginId: "acme",
          scope: { kinds: ["component"] },
          component: "widget",
        }),
      ],
      components: { "acme:widget": Header as Type<unknown> },
    });
    page.set({
      route: "/docs/classes/RamAdapter",
      pageUid: "uid",
      pageKind: "class",
      tags: ["beta"],
    });

    mount(injector, { slot: "docs.header" });

    const mounted = container.createComponent.mock.calls.length;
    expect(mounted).toBe(1);
  });
});
