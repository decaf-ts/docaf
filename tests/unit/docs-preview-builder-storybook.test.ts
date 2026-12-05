import {
  DocComponentModel,
  DocComponentPreviewModel,
  DocExampleModel,
  DocletModel,
  DocsIds,
} from "../../src/models";
import type { PublicationDataset } from "../../src/publisher/dataset";
import { PreviewBuilder } from "../../src/publisher/PreviewBuilder";

function dataset(): {
  data: PublicationDataset;
  componentUid: string;
  nativeUid: string;
  storybookUid: string;
} {
  const componentUid = DocsIds.component(
    "angular",
    "widget.component.ts",
    "WidgetComponent"
  );
  const docletUid = DocsIds.doclet("fixture", "WidgetComponent");
  const storybookUid = DocsIds.componentPreview(
    componentUid,
    "storybook:widget--primary"
  );
  const nativeUid = DocsIds.componentPreview(componentUid, "Widget");
  const doclet = new DocletModel({
    uid: docletUid,
    name: "WidgetComponent",
    longname: "fixture.WidgetComponent",
    kind: "class",
    exampleIds: ["example:widget"],
  });
  const component = new DocComponentModel({
    uid: componentUid,
    docletUid,
    framework: "angular",
    name: "WidgetComponent",
    exportName: "WidgetComponent",
    sourceFile: "widget.component.ts",
    standalone: true,
    previewUids: [storybookUid],
  });
  const storybook = new DocComponentPreviewModel({
    uid: storybookUid,
    componentUid,
    name: "widget--primary",
    kind: "storybook",
    framework: "angular",
    entry: "widget--primary",
    sourceFile: "widget.component.ts",
    storybookFile: "widget.stories.ts",
    storybookExport: "Primary",
    iframeUrl: "https://stories.example.test/iframe.html?id=widget--primary",
    controls: [],
    inputDefaults: {},
  });
  return {
    componentUid,
    nativeUid,
    storybookUid,
    data: {
      doclets: [doclet],
      tags: [],
      types: [],
      parameters: [],
      returns: [],
      signatures: [],
      examples: [
        new DocExampleModel({
          uid: "example:widget",
          ownerUid: docletUid,
          index: 0,
          code: "",
          caption: "Widget",
        }),
      ],
      sources: [],
      references: [],
      components: [component],
      componentProperties: [],
      componentEvents: [],
      componentPreviews: [storybook],
      tutorials: [],
    },
  };
}

describe("PreviewBuilder storybook preservation", () => {
  it("keeps a storybook preview while rebuilding the native example preview", () => {
    const { data, componentUid, nativeUid, storybookUid } = dataset();

    new PreviewBuilder().process(data);

    expect(data.componentPreviews).toHaveLength(2);
    const byUid = new Map(data.componentPreviews.map((preview) => [preview.uid, preview]));
    expect([...byUid.keys()]).toEqual(
      [...byUid.keys()].sort((a, b) => a.localeCompare(b))
    );
    expect(byUid.has(nativeUid)).toBe(true);
    expect(byUid.get(nativeUid)).toMatchObject({
      componentUid,
      kind: "native",
    });
    expect(byUid.get(storybookUid)).toMatchObject({
      componentUid,
      kind: "storybook",
      storybookFile: "widget.stories.ts",
      storybookExport: "Primary",
      iframeUrl: "https://stories.example.test/iframe.html?id=widget--primary",
    });

    expect(data.components[0].previewUids).toEqual(
      [nativeUid, storybookUid].sort()
    );
  });

  it("re-runs deterministically without duplicating the storybook preview", () => {
    const { data, nativeUid, storybookUid } = dataset();
    const builder = new PreviewBuilder();

    builder.process(data);
    const first = {
      uids: data.componentPreviews.map((preview) => preview.uid),
      previewUids: [...(data.components[0].previewUids ?? [])],
    };
    builder.process(data);
    const second = {
      uids: data.componentPreviews.map((preview) => preview.uid),
      previewUids: [...(data.components[0].previewUids ?? [])],
    };

    expect(data.componentPreviews).toHaveLength(2);
    expect(first).toEqual(second);
    expect(first.uids).toEqual(
      [nativeUid, storybookUid].sort((a, b) => a.localeCompare(b))
    );
  });
});
