import { CommonModule } from "@angular/common";
import { RouterLink } from "@angular/router";
import { ChangeDetectorRef } from "@angular/core";
import { Component } from "@angular/core";
import { ComponentRef } from "@angular/core";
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
   * @description Whether the preview can mount a live component with meaningful
   * content. Required inputs must all have a usable value, and at least one
   * input must produce visible content; otherwise the designed fallback is
   * shown instead of an empty stage or a required-input (NG0950) error.
   * @returns {boolean} `true` when a live render has usable, visible content.
   */
  get canRenderLive(): boolean {
    const preview = this.preview;
    if (!preview || preview.kind === "storybook" || preview.kind === "none")
      return false;
    const hasMissingRequiredInput = (preview.controls ?? []).some(
      (control) => control.required && !this.hasUsableValue(control.value)
    );
    if (hasMissingRequiredInput) return false;
    return Object.values(preview.initialProps ?? {}).some((value) =>
      this.hasVisibleContent(value)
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
   * @description Whether a preview input value produces visible content on its
   * own. Boolean flags and empty values do not count, so a component whose only
   * props are flags shows the designed fallback rather than an empty stage.
   * @param {unknown} value - the candidate input value.
   * @returns {boolean} `true` when the value renders visible content.
   */
  private hasVisibleContent(value: unknown): boolean {
    if (typeof value === "boolean") return false;
    return this.hasUsableValue(value);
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
      const ref = this.previewHost.createComponent(component);
      this.componentRef = ref;
      this.hasComponent = true;
      const inputs: Record<string, unknown> = {
        ...preview.initialProps,
        ...Object.fromEntries(
          (preview.controls ?? [])
            .filter((control) => control.value !== undefined)
            .map((control) => [control.alias ?? control.name, control.value])
        ),
      };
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
    } finally {
      this.loading = false;
      this.changeDetector.detectChanges();
    }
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
  }

}
