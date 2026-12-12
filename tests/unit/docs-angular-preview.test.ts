jest.mock("@angular/core", () => {
  const decorator = () => () => undefined;
  class InjectionToken {
    constructor(public readonly description: string) {}
  }
  return {
    Component: decorator,
    Directive: decorator,
    Injectable: decorator,
    Inject: decorator,
    Input: decorator,
    Output: decorator,
    ViewChild: decorator,
    HostListener: decorator,
    InjectionToken,
  };
});

jest.mock("@angular/common", () => ({
  CommonModule: class CommonModule {},
}));

jest.mock("@angular/platform-browser", () => ({
  DomSanitizer: class DomSanitizer {},
  SafeResourceUrl: class SafeResourceUrl {},
}));

jest.mock("@angular/router", () => ({
  RouterLink: class RouterLink {},
  Router: class Router {},
  NavigationEnd: class NavigationEnd {},
}));

jest.mock("@decaf-ts/for-angular", () => {
  class LayoutComponent {}
  class NgxRenderingEngine {
    static readonly registry = new Map<string, unknown>();

    async initialize(): Promise<void> {
      // Registration is the observable the docs adapter relies on.
    }

    static components(selector?: string): unknown {
      if (!selector) return [...this.registry.keys()];
      if (!this.registry.has(selector))
        throw new Error(`Component "${selector}" is not registered`);
      return this.registry.get(selector);
    }

    static registerComponent(name: string, constructor: unknown): void {
      if (this.registry.has(name)) {
        throw new Error(`Component "${name}" is already registered`);
      }
      this.registry.set(name, constructor);
    }
  }
  return { LayoutComponent, NgxRenderingEngine };
});

import { DocsPreviewComponent } from "../../src/for-angular/rendering/DocsAngularComponents";
import type {
  DocsPreviewControlEntry,
  DocsPreviewEntry,
} from "../../src/ui";

interface FakeEmitter {
  subscribe: jest.Mock;
  emit: jest.Mock;
}

interface FakeRef {
  instance: Record<string, FakeEmitter>;
  setInput: jest.Mock;
  destroy: jest.Mock;
  location: { nativeElement: MockHostChild };
}

interface FakeRuntime {
  previewLoader: jest.Mock;
  registerPreview: jest.Mock;
}

interface MockHostChild {
  parentNode: MockHost | null;
}

interface MockHost {
  children: MockHostChild[];
  appendChild: jest.Mock;
  parentNode?: MockHost | null;
}

interface Harness {
  component: DocsPreviewComponent;
  runtime: FakeRuntime;
  changeDetector: { detectChanges: jest.Mock };
  viewContainer: { createComponent: jest.Mock };
  ref: FakeRef;
  inputs: Record<string, unknown>;
  listeners: ((event: unknown) => void)[];
  subscription: { unsubscribe: jest.Mock };
  hostChild: MockHostChild;
}

interface HarnessOptions {
  runtime?: FakeRuntime;
  hostElement?: MockHost;
}

function previewEntry(
  overrides: Partial<DocsPreviewEntry> = {}
): DocsPreviewEntry {
  return {
    uid: "preview:widget",
    title: "DocWidgetComponent preview",
    framework: "angular",
    entry: "component:widget",
    kind: "native",
    initialProps: { label: "hello" },
    controls: [
      {
        name: "count",
        alias: "itemCount",
        kind: "input",
        typeText: "number",
        required: true,
        value: 3,
      },
      {
        name: "label",
        kind: "input",
        typeText: "string",
        optional: true,
        value: "hello",
      },
    ],
    events: ["changed"],
    ...overrides,
  };
}

function harness(
  loader: (() => Promise<unknown>) | undefined,
  options: HarnessOptions = {}
): Harness {
  const inputs: Record<string, unknown> = {};
  const listeners: ((event: unknown) => void)[] = [];
  const subscription = { unsubscribe: jest.fn() };
  const emitter: FakeEmitter = {
    subscribe: jest.fn((listener: (event: unknown) => void) => {
      listeners.push(listener);
      return subscription;
    }),
    emit: jest.fn(),
  };
  const hostChild: MockHostChild = { parentNode: null };
  const ref: FakeRef = {
    instance: { changed: emitter },
    setInput: jest.fn((name: string, value: unknown) => {
      inputs[name] = value;
    }),
    destroy: jest.fn(),
    location: { nativeElement: hostChild },
  };
  const runtime: FakeRuntime = options.runtime ?? {
    previewLoader: jest.fn((key: string | undefined) =>
      key === "component:widget" ? loader : undefined
    ),
    registerPreview: jest.fn(),
  };
  const changeDetector = { detectChanges: jest.fn() };
  const viewContainer = {
    createComponent: jest.fn(() => ref),
  };
  const injector = { get: jest.fn(() => runtime) };
  const component = new DocsPreviewComponent(
    injector as never,
    changeDetector as never
  );
  component.previewHost = viewContainer as never;
  if (options.hostElement)
    component.previewHostElement = {
      nativeElement: options.hostElement,
    } as never;
  return {
    component,
    runtime,
    changeDetector,
    viewContainer,
    ref,
    inputs,
    listeners,
    subscription,
    hostChild,
  };
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function createHost(): MockHost {
  return {
    children: [],
    appendChild: jest.fn(function (
      this: MockHost,
      child: MockHostChild
    ): void {
      this.children.push(child);
      child.parentNode = this;
    }),
    parentNode: null,
  };
}

describe("DocsPreviewComponent native Angular preview", () => {
  it("loads the component and applies model-driven input controls", async () => {
    const FakeComponent = class FakePreview {};
    const test = harness(async () => FakeComponent);
    test.component.value = previewEntry();

    test.component.ngAfterViewInit();
    await flush();

    expect(test.component.hasComponent).toBe(true);
    expect(test.component.error).toBeUndefined();
    expect(test.viewContainer.createComponent).toHaveBeenCalledWith(
      FakeComponent
    );
    expect(test.inputs).toMatchObject({ itemCount: 3, label: "hello" });
    expect(test.changeDetector.detectChanges).toHaveBeenCalled();
  });

  it("updates the rendered component when a control changes", async () => {
    const test = harness(async () => class FakePreview {});
    const entry = previewEntry();
    test.component.value = entry;
    test.component.ngAfterViewInit();
    await flush();
    test.ref.setInput.mockClear();

    const label = entry.controls.find(
      (control) => control.name === "label"
    ) as DocsPreviewControlEntry;
    test.component.setControl(label, "updated label");

    expect(test.ref.setInput).toHaveBeenCalledWith("label", "updated label");
    expect(label.value).toBe("updated label");
    expect(test.changeDetector.detectChanges).toHaveBeenCalled();
    expect(test.component.error).toBeUndefined();
  });

  it("observes component output events", async () => {
    const test = harness(async () => class FakePreview {});
    test.component.value = previewEntry();
    test.component.ngAfterViewInit();
    await flush();

    expect(test.listeners).toHaveLength(1);
    test.listeners[0]({ value: "updated label" });

    expect(test.component.events).toEqual([
      { name: "changed", value: { value: "updated label" } },
    ]);
  });

  it("fails gracefully when the preview loader throws", async () => {
    const test = harness(async () => {
      throw new Error("boom");
    });
    test.component.value = previewEntry();

    test.component.ngAfterViewInit();
    await flush();

    expect(test.component.hasComponent).toBe(false);
    expect(test.component.error).toContain("Preview failed to load: boom");
    expect(test.viewContainer.createComponent).not.toHaveBeenCalled();
  });

  it("fails gracefully when no preview loader is registered", async () => {
    const test = harness(undefined);
    test.component.value = previewEntry({
      entry: "component:missing",
      uid: "preview:missing",
    });

    test.component.ngAfterViewInit();
    await flush();

    expect(test.component.hasComponent).toBe(false);
    expect(test.component.error).toBeUndefined();
    expect(test.runtime.previewLoader).toHaveBeenCalledWith("component:missing");
    expect(test.viewContainer.createComponent).not.toHaveBeenCalled();
  });

  it("tears down outputs and the component instance on destroy", async () => {
    const test = harness(async () => class FakePreview {});
    test.component.value = previewEntry();
    test.component.ngAfterViewInit();
    await flush();

    test.component.ngOnDestroy();

    expect(test.subscription.unsubscribe).toHaveBeenCalled();
    expect(test.ref.destroy).toHaveBeenCalled();
  });

  it("reports an unsupported control update without throwing", async () => {
    const test = harness(async () => class FakePreview {});
    test.component.value = previewEntry();
    test.component.ngAfterViewInit();
    await flush();
    test.ref.setInput.mockImplementation(() => {
      throw new Error("No input named mystery");
    });

    const control: DocsPreviewControlEntry = {
      name: "mystery",
      kind: "input",
    };
    test.component.setControl(control, "value");

    expect(test.component.error).toContain('Failed to update "mystery"');
  });

  it("mounts a native preview even when the build recorded no initial props", async () => {
    const FakeComponent = class FakePreview {};
    const test = harness(async () => FakeComponent);
    test.component.value = previewEntry({
      initialProps: {},
      controls: [],
    });

    test.component.ngAfterViewInit();
    await flush();

    expect(test.component.hasComponent).toBe(true);
    expect(test.component.error).toBeUndefined();
    expect(test.viewContainer.createComponent).toHaveBeenCalledWith(
      FakeComponent
    );
    expect(test.inputs).toEqual({});
  });

  it("mounts independent duplicate previews for the same key without starving one", async () => {
    const First = class FirstPreview {};
    const firstHost = createHost();
    const first = harness(async () => First, { hostElement: firstHost });
    first.component.value = previewEntry();
    first.component.ngAfterViewInit();
    await flush();
    expect(first.component.hasComponent).toBe(true);

    const Second = class SecondPreview {};
    const secondHost = createHost();
    const second = harness(async () => Second, {
      runtime: first.runtime,
      hostElement: secondHost,
    });
    second.component.value = previewEntry();
    second.component.ngAfterViewInit();
    await flush();

    expect(second.component.hasComponent).toBe(true);
    expect(second.component.error).toBeUndefined();
    expect(second.viewContainer.createComponent).toHaveBeenCalledWith(First);
    expect(second.viewContainer.createComponent).toHaveBeenCalledTimes(1);
    expect(first.viewContainer.createComponent).toHaveBeenCalledWith(First);
  });

  it("falls back instead of recursively mounting the same preview key inside a preview host", async () => {
    const First = class FirstPreview {};
    const firstHost = createHost();
    const first = harness(async () => First, { hostElement: firstHost });
    first.component.value = previewEntry();
    first.component.ngAfterViewInit();
    await flush();
    expect(first.component.hasComponent).toBe(true);

    const Second = class SecondPreview {};
    const nestedHost = createHost();
    nestedHost.parentNode = firstHost;
    const nested = harness(async () => Second, {
      runtime: first.runtime,
      hostElement: nestedHost,
    });
    nested.component.value = previewEntry();
    nested.component.ngAfterViewInit();
    await flush();

    expect(nested.component.hasComponent).toBe(false);
    expect(nested.component.error).toBeUndefined();
    expect(nested.viewContainer.createComponent).not.toHaveBeenCalled();

    first.component.ngOnDestroy();

    const Third = class ThirdPreview {};
    const siblingHost = createHost();
    const third = harness(async () => Third, {
      runtime: first.runtime,
      hostElement: siblingHost,
    });
    third.component.value = previewEntry();
    third.component.ngAfterViewInit();
    await flush();
    expect(third.component.hasComponent).toBe(true);
  });

  it("detects nesting through the host contains relationship", async () => {
    const host = createHost();
    const nested = createHost();
    const contains = jest.fn((node: unknown) => node === nested);
    (host as unknown as { contains: typeof contains }).contains = contains;
    const test = harness(async () => class FakePreview {}, {
      hostElement: nested,
    });
    test.component.value = previewEntry();
    const first = harness(async () => class FirstPreview {}, {
      runtime: test.runtime,
      hostElement: host,
    });
    first.component.value = previewEntry();
    first.component.ngAfterViewInit();
    await flush();
    expect(first.component.hasComponent).toBe(true);

    test.component.ngAfterViewInit();
    await flush();

    expect(contains).toHaveBeenCalledWith(nested);
    expect(test.component.hasComponent).toBe(false);
  });

  it("moves the created component host into the preview host element", async () => {
    const host = createHost();
    const test = harness(async () => class FakePreview {}, {
      hostElement: host,
    });
    test.component.value = previewEntry();

    test.component.ngAfterViewInit();
    await flush();

    expect(host.appendChild).toHaveBeenCalledWith(test.hostChild);
    expect(host.children).toContain(test.hostChild);
    expect(test.hostChild.parentNode).toBe(host);
    expect(test.component.hasComponent).toBe(true);
  });
});
