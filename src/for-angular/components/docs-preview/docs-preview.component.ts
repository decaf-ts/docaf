import { CommonModule } from "@angular/common";
import { RouterLink } from "@angular/router";
import { ChangeDetectorRef } from "@angular/core";
import { Component } from "@angular/core";
import { ComponentRef } from "@angular/core";
import { ElementRef } from "@angular/core";
import { SimpleChanges } from "@angular/core";
import { Type } from "@angular/core";
import { ViewChild } from "@angular/core";
import { ViewContainerRef } from "@angular/core";
import { DocsPreviewControlEntry } from "../../../ui/views/DocsViews";
import { DocsPreviewEntry } from "../../../ui/views/DocsViews";
import { Injector } from "@angular/core";
import { DocsAngularRuntime } from "../../runtime/DocsAngularRuntime";
import { DocsBlockBase } from "../docs-block-base";
import { fieldValue } from "../docs-shared";

/**
 * @description Renders a live, interactive preview of a documented component.
 * @summary Native target of the "docs.preview" element. Loads the preview
 * component through the {@link DocsAngularRuntime} preview loader, instantiates
 * it in a guarded view container with the preview's initial props, binds
 * per-input controls (updating inputs live via `setInput`), collects emitted
 * outputs into an event log, and tears everything down on destroy or input
 * change. Loading, missing-loader, and failure states are announced to assistive
 * technology; storybook previews are rendered by the dedicated `docs-storybook`
 * component instead.
 * @component DocsPreviewComponent
 * @story ./docs-preview.stories.ts
 * @story-export Default
 * @example
 * <docs-preview [value]="previewEntry"></docs-preview>
 * @category Components
 */
@Component({
  selector: "docs-preview",
  standalone: true,
  imports: [
    CommonModule,
    RouterLink
  ],
  templateUrl: "./docs-preview.component.html",
  styleUrl: "./docs-preview.component.css",
})
export class DocsPreviewComponent extends DocsBlockBase {

  @ViewChild("previewHost", { read: ViewContainerRef })
  previewHost?: ViewContainerRef;

  @ViewChild("previewHost", { read: ElementRef })
  previewHostElement?: ElementRef<HTMLElement>;

  error?: string;
  loading = false;
  hasComponent = false;
  events: { name: string; value: unknown }[] = [];

  /**
   * @description Root docs runtime used to resolve preview loaders and to
   * register previews from the page at runtime.
   */
  readonly runtime: DocsAngularRuntime;

  private componentRef?: ComponentRef<Record<string, unknown>>;
  private subscriptions: (() => void)[] = [];
  private previewKey?: string;

  constructor(
    injector: Injector,
    private readonly changeDetector: ChangeDetectorRef
  ) {
    super();
    this.runtime = injector.get(DocsAngularRuntime);
  }

  get preview(): DocsPreviewEntry | undefined {
    if (this.isPreviewEntry(this.value)) return this.value;
    for (const block of this.blocks) {
      const candidate = fieldValue(block);
      if (this.isPreviewEntry(candidate)) return candidate;
    }
    return undefined;
  }

  /**
   * @description Whether to render the preview section at all.
   * @summary True for any non-storybook preview entry, including the `"none"`
   * placeholder the docs build emits when a page has no mountable component.
   * Those placeholders still render the section so its designed "preview not
   * available" fallback is visible; {@link canRenderLive} separately decides
   * whether a live component is actually mounted inside it.
   */
  get isRenderable(): boolean {
    return Boolean(this.preview) && this.preview?.kind !== "storybook";
  }

  /**
   * @description Whether the preview can mount a live component.
   * @summary A native preview mounts whenever a preview loader is registered and
   * none of its required inputs are missing a usable value, even when the build
   * recorded no initial props: most documented components carry their own
   * defaults and render meaningful content on their own. Requiring at least one
   * visible input value would otherwise leave every such page on the designed
   * fallback instead of showing the live component. Components whose required,
   * runtime-only inputs cannot be supplied keep the designed fallback so no
   * required-input (NG0950) error is thrown.
   * @returns {boolean} `true` when a live render can be mounted.
   */
  get canRenderLive(): boolean {
    const preview = this.preview;
    if (!preview || preview.kind === "storybook" || preview.kind === "none")
      return false;
    const hasMissingRequiredInput = (preview.controls ?? []).some(
      (control) => control.required && !this.hasUsableValue(control.value)
    );
    if (hasMissingRequiredInput) return false;
    return Boolean(
      this.runtime.previewLoader(preview.entry) ??
        this.runtime.previewLoader(preview.uid)
    );
  }

  /**
   * @description The preview controls worth showing: required inputs plus any
   * input that already carries a usable value. Inherited, unset block inputs
   * (children, className, ...) are hidden so the preview stays focused on the
   * documented component's real surface.
   */
  get visibleControls(): DocsPreviewControlEntry[] {
    return (this.preview?.controls ?? []).filter(
      (control) => control.required || this.hasUsableValue(control.value)
    );
  }

  /**
   * @description Whether a preview input value is present and usable, excluding
   * serialized sentinels such as the literal strings "undefined", "null", "[]"
   * or "{}" that the docs build emits for absent defaults.
   * @param {unknown} value - the candidate input value.
   * @returns {boolean} `true` when the value carries a usable input.
   */
  private hasUsableValue(value: unknown): boolean {
    if (value === undefined || value === null) return false;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed.length) return false;
      return !["undefined", "null", "[]", "{}", "nan"].includes(
        trimmed.toLowerCase()
      );
    }
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object")
      return Object.keys(value as Record<string, unknown>).length > 0;
    return true;
  }

  /**
   * @description Source file backing the preview, preferring the live source
   * and falling back to the storybook story file.
   */
  get sourceFile(): string | undefined {
    return this.preview?.sourceFile ?? this.preview?.storybookFile;
  }

  private isPreviewEntry(value: unknown): value is DocsPreviewEntry {
    if (!value || typeof value !== "object") return false;
    return typeof (value as Partial<DocsPreviewEntry>).entry === "string";
  }

  asBoolean(value: unknown): boolean {
    return Boolean(value);
  }

  asString(value: unknown): string {
    return value === undefined || value === null ? "" : String(value);
  }

  isNumber(control: DocsPreviewControlEntry): boolean {
    return control.typeText === "number" || typeof control.value === "number";
  }

  setControl(control: DocsPreviewControlEntry, value: unknown): void {
    control.value = value;
    this.applyInput(control.alias ?? control.name, value);
  }

  clearEvents(): void {
    this.events = [];
  }

  ngAfterViewInit(): void {
    void this.load();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes["value"] && !changes["value"].firstChange) {
      void this.load();
    }
  }

  ngOnDestroy(): void {
    this.teardown();
  }

  /**
   * @description Loads and mounts the preview component described by the
   * current {@link preview}.
   * @summary Tears down any previous render, resolves the preview loader by
   * entry then uid, instantiates the component in {@link previewHost}, and
   * applies initial props and control values. Only usable values are applied
   * (skipping serialized sentinels via {@link hasUsableValue}) so absent
   * defaults do not override component defaults; emitted outputs are subscribed
   * to the event log. Storybook, `"none"`, and missing-loader previews leave the
   * stage in its designed fallback state, and failures surface through
   * {@link error} instead of throwing.
   * @returns {Promise<void>} Resolves when loading settles, successfully or not.
   */
  private async load(): Promise<void> {
    this.teardown();
    this.error = undefined;
    this.hasComponent = false;
    const preview = this.preview;
    if (!preview || preview.kind === "storybook" || preview.kind === "none")
      return;
    this.loading = true;
    this.changeDetector.detectChanges();
    try {
      const runtime = this.runtime;
      const loader =
        runtime.previewLoader(preview.entry) ??
        runtime.previewLoader(preview.uid);
      if (!loader) return;
      const component = (await loader()) as Type<Record<string, unknown>>;
      if (!this.previewHost) return;
      const key = preview.entry || preview.uid;
      if (!claimPreview(runtime, key, this.previewContainer())) return;
      this.previewKey = key;
      const ref = this.previewHost.createComponent(component);
      this.componentRef = ref;
      this.hasComponent = true;
      this.mountIntoHost(ref);
      const controls = preview.controls ?? [];
      const publicName = new Map(
        controls.map((control) => [control.name, control.alias ?? control.name])
      );
      const inputs: Record<string, unknown> = {};
      for (const [name, value] of Object.entries(preview.initialProps ?? {}))
        inputs[publicName.get(name) ?? name] = value;
      for (const control of controls)
        if (control.value !== undefined)
          inputs[control.alias ?? control.name] = control.value;
      for (const [name, value] of Object.entries(inputs)) {
        if (!this.hasUsableValue(value)) continue;
        try {
          ref.setInput(name, value);
        } catch {
          // Unsupported inputs keep the component defaults.
        }
      }
      this.subscribeOutputs(ref);
      this.changeDetector.detectChanges();
    } catch (error) {
      this.error = "Preview failed to load: " + ((error as Error).message ?? error);
      this.releasePreview();
    } finally {
      this.loading = false;
      this.changeDetector.detectChanges();
    }
  }

  // ViewContainerRef inserts the created component next to its anchor element,
  // which would leave the parcel outside `.docs-preview-host`. Move the
  // component host inside the host element so the stage owns the live preview
  // and the documented `data-preview-*` host wrapper contains it.
  private mountIntoHost(ref: ComponentRef<Record<string, unknown>>): void {
    const host = this.previewHostElement?.nativeElement;
    const element = (ref.location as { nativeElement?: HTMLElement } | undefined)
      ?.nativeElement;
    if (!host || !element || element.parentNode === host) return;
    host.appendChild(element);
  }

  private previewContainer(): Node | undefined {
    return this.previewHostElement?.nativeElement;
  }

  private subscribeOutputs(ref: ComponentRef<Record<string, unknown>>): void {
    const instance = ref.instance as Record<string, unknown>;
    for (const [name, value] of Object.entries(instance)) {
      const emitter = value as {
        subscribe?: (listener: (event: unknown) => void) => { unsubscribe(): void };
        emit?: (...args: unknown[]) => void;
      };
      if (
        !emitter ||
        typeof emitter.subscribe !== "function" ||
        typeof emitter.emit !== "function"
      )
        continue;
      const subscription = emitter.subscribe((event) => {
        this.events = [...this.events, { name, value: event }];
        this.changeDetector.detectChanges();
      });
      this.subscriptions.push(() => subscription.unsubscribe());
    }
  }

  private applyInput(name: string, value: unknown): void {
    if (!this.componentRef) return;
    try {
      this.componentRef.setInput(name, value);
      this.changeDetector.detectChanges();
    } catch (error) {
      this.error = 'Failed to update "' + name + '": ' + ((error as Error).message ?? error);
    }
  }

  private teardown(): void {
    for (const unsubscribe of this.subscriptions) unsubscribe();
    this.subscriptions = [];
    this.componentRef?.destroy();
    this.componentRef = undefined;
    this.releasePreview();
  }

  private releasePreview(): void {
    if (!this.previewKey) return;
    releasePreview(this.runtime, this.previewKey, this.previewContainer());
    this.previewKey = undefined;
  }

}

// Per-runtime set of preview keys currently mounted, keyed by the preview's
// host container. A nested preview instance (one rendered inside another
// mounted preview's host, directly or through a layout) that re-enters the same
// key falls back instead of recursing without bound. Independent duplicate
// instances elsewhere in the DOM still mount, so a hidden or repeated preview
// cannot starve the visible one by claiming the key first.
const activePreviews = new WeakMap<object, Map<string, Set<Node>>>();

function previewClaims(runtime: object): Map<string, Set<Node>> {
  let claims = activePreviews.get(runtime);
  if (!claims) {
    claims = new Map<string, Set<Node>>();
    activePreviews.set(runtime, claims);
  }
  return claims;
}

function isNestedPreview(node: Node, ancestor: Node): boolean {
  if (node === ancestor) return true;
  if (typeof ancestor.contains === "function")
    return ancestor.contains(node);
  let current = node.parentNode;
  while (current) {
    if (current === ancestor) return true;
    current = current.parentNode;
  }
  return false;
}

function claimPreview(
  runtime: object,
  key: string,
  host: Node | undefined
): boolean {
  if (!host) return true;
  const claims = previewClaims(runtime);
  let hosts = claims.get(key);
  if (!hosts) {
    hosts = new Set<Node>();
    claims.set(key, hosts);
  }
  for (const existing of hosts)
    if (isNestedPreview(host, existing)) return false;
  hosts.add(host);
  return true;
}

function releasePreview(
  runtime: object,
  key: string,
  host: Node | undefined
): void {
  if (!host) return;
  activePreviews.get(runtime)?.get(key)?.delete(host);
}
