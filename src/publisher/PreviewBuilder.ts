import {
  DocComponentModel,
  DocComponentPreviewModel,
  DocExampleModel,
  DocsIds,
  type DocletModel,
} from "../models";
import type { PublicationDataset } from "./dataset";

/**
 * @description Builds executable preview descriptors from documented examples.
 * @summary For every component entry whose doclet carries `@example` tags, a
 * DocComponentPreviewModel is created referencing the component entry, its
 * configurable surface (property and event names) and any input defaults
 * parsed from the example code. Example records remain the source of truth; a
 * preview only references the component entry and its configurable surface,
 * and the resulting collection replaces `dataset.componentPreviews` sorted by
 * uid.
 */
export class PreviewBuilder {
  process(dataset: PublicationDataset): void {
    const doclets = new Map(dataset.doclets.map((doclet) => [doclet.uid, doclet]));
    const examples = new Map(
      dataset.examples.map((example) => [example.uid, example])
    );
    const preserved = dataset.componentPreviews.filter(
      (preview) => preview.kind && preview.kind !== "native"
    );
    const previews: DocComponentPreviewModel[] = [];

    for (const component of dataset.components) {
      const doclet = doclets.get(component.docletUid);
      const componentProperties = dataset.componentProperties.filter(
        (property) => property.componentUid === component.uid
      );
      const properties = componentProperties.map((property) => property.name);
      const aliases = new Map<string, string>();
      for (const property of componentProperties) {
        if (property.alias && property.alias !== property.name)
          aliases.set(property.name, property.alias);
      }
      const events = dataset.componentEvents
        .filter((event) => event.componentUid === component.uid)
        .map((event) => event.name);
      if (doclet?.exampleIds?.length) {
        let order = 0;
        for (const exampleUid of doclet.exampleIds) {
          const example = examples.get(exampleUid);
          if (!example) continue;
          previews.push(
            this.preview(
              component,
              doclet,
              example,
              properties,
              aliases,
              events,
              order
            )
          );
          order += 1;
        }
      }
      const componentPreviews = [...previews, ...preserved].filter(
        (preview) => preview.componentUid === component.uid
      );
      component.previewUids = [
        ...new Set(componentPreviews.map((preview) => preview.uid)),
      ].sort();
    }

    const merged = new Map<string, DocComponentPreviewModel>();
    for (const preview of [...previews, ...preserved])
      merged.set(preview.uid, preview);
    dataset.componentPreviews = [...merged.values()].sort((a, b) =>
      a.uid.localeCompare(b.uid)
    );
  }

  private preview(
    component: DocComponentModel,
    doclet: DocletModel,
    example: DocExampleModel,
    properties: string[],
    aliases: ReadonlyMap<string, string>,
    events: string[],
    order: number
  ): DocComponentPreviewModel {
    const name = this.nameFor(example, component, order);
    return new DocComponentPreviewModel({
      uid: DocsIds.componentPreview(component.uid, name),
      componentUid: component.uid,
      name,
      kind: "native",
      framework: component.framework,
      entry: component.uid,
      sourceFile: component.sourceFile,
      controls: properties,
      inputDefaults: this.defaultsFrom(example.code, properties, aliases),
    });
  }

  private nameFor(
    example: DocExampleModel,
    component: DocComponentModel,
    order: number
  ): string {
    const base =
      example.caption ??
      (order === 0
        ? component.name
        : `${component.name}-${order + 1}`);
    return base.replace(/\s+/g, " ").trim();
  }

  /**
   * @description Resolves the input defaults declared by an example for the
   * given component properties.
   * @summary Each property is looked up by its declared name and, when an
   * alias exists, by that alias, so Angular templates binding the public input
   * (for example `[itemCount]="10"` for `itemCount -> count`) still populate
   * the underlying property. Four sources are tried in precedence order:
   * object-literal `name: value` / `alias: value`, then template bindings
   * (`[alias]="literal"` / `alias="literal"`). The first literal found wins and
   * is typed by `literal()`; properties with no resolvable value are omitted.
   * @param {string} code - The example source to scan for declared defaults.
   * @param {readonly string[]} properties - Declared component property names
   * to resolve defaults for.
   * @param {ReadonlyMap<string, string>} [aliases] - Map of property name to
   * public input alias; defaults to an empty map, disabling alias lookup.
   * @returns {Record<string, string | number | boolean>} Resolved, typed
   * defaults keyed by the declared property name.
   */
  private defaultsFrom(
    code: string,
    properties: readonly string[],
    aliases: ReadonlyMap<string, string> = new Map()
  ): Record<string, string | number | boolean> {
    const defaults: Record<string, string | number | boolean> = {};
    for (const property of properties) {
      const alias = aliases.get(property);
      const value =
        this.defaultValue(code, property) ??
        (alias ? this.defaultValue(code, alias) : undefined) ??
        this.bindingValue(code, property) ??
        (alias ? this.bindingValue(code, alias) : undefined);
      if (value === undefined) continue;
      defaults[property] = this.literal(value);
    }
    return defaults;
  }

  /**
   * @description Extracts an Angular template binding default for an input.
   * @summary Matches both property (`[alias]="literal"`/`[name]="literal"`) and
   * plain attribute (`alias="literal"`/`name="literal"`) syntax. Bracketed
   * bindings only accept real literals (quoted string, number or boolean);
   * plain attributes are treated as strings, matching HTML semantics.
   * @param {string} code - The example source to scan for the binding.
   * @param {string} name - Property or input alias to match as the attribute.
   * @returns {string | undefined} The matched literal as written (JSON-quoted
   * for plain string attributes), or undefined when absent or non-literal.
   */
  private bindingValue(code: string, name: string): string | undefined {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const bracketed = new RegExp(
      `\\[\\s*${escaped}\\s*\\]\\s*=\\s*(['"])([\\s\\S]*?)\\1`
    ).exec(code);
    if (bracketed) {
      const inner = bracketed[2].trim();
      if (/^(['"]).*\1$/.test(inner) && inner.length >= 2) return inner;
      if (/^(?:true|false|-?\d+(?:\.\d+)?)$/.test(inner)) return inner;
      return undefined;
    }
    const plain = new RegExp(
      `(?:^|[\\s>])${escaped}\\s*=\\s*(['"])([\\s\\S]*?)\\1`
    ).exec(code);
    if (plain) {
      const inner = plain[2];
      if (/^(?:true|false|-?\d+(?:\.\d+)?)$/.test(inner)) return inner;
      return JSON.stringify(inner);
    }
    return undefined;
  }

  private defaultValue(code: string, property: string): string | undefined {
    const isIdentifierCharacter = (character: string): boolean =>
      /[A-Za-z0-9_$]/.test(character);
    for (const name of [property, `"${property}"`, `'${property}'`]) {
      let index = code.indexOf(name);
      while (index >= 0) {
        const quoted = name !== property;
        const boundaryBefore =
          quoted || index === 0 || !isIdentifierCharacter(code[index - 1]);
        let cursor = index + name.length;
        while (/\s/.test(code[cursor] ?? "")) cursor += 1;
        if (boundaryBefore && code[cursor] === ":") {
          cursor += 1;
          while (/\s/.test(code[cursor] ?? "")) cursor += 1;
          const value = this.literalAt(code, cursor);
          if (value !== undefined) return value;
        }
        index = code.indexOf(name, index + 1);
      }
    }
    return undefined;
  }

  private literalAt(code: string, index: number): string | undefined {
    const quote = code[index];
    if (quote === '"' || quote === "'") {
      const end = code.indexOf(quote, index + 1);
      return end > index ? code.slice(index, end + 1) : undefined;
    }
    const match = /^(?:true|false|-?\d+(?:\.\d+)?)/.exec(code.slice(index));
    return match ? match[0] : undefined;
  }

  private literal(value: string): string | number | boolean {
    if (value === "true") return true;
    if (value === "false") return false;
    if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
    return value.slice(1, -1);
  }
}
