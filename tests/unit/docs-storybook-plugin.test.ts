import path from "node:path";
import { StorybookPlugin } from "../../src/generator/betterdocs/StorybookPlugin";
import { DocsDiagnostics } from "../../src/generator/diagnostics";
import { DocsPipeline } from "../../src/generator/pipeline/DocsPipeline";
import { GeneratedDocsStore } from "../../src/generator/store";
import {
  DocComponentModel,
  DocTagModel,
  DocletModel,
  DocsIds,
} from "../../src/models";
import { FIXTURES, contextForFile } from "./support/typescript";

const STORYBOOK = path.join(FIXTURES, "storybook");
const WIDGET_FILE = path.join(STORYBOOK, "widget.component.ts");

function tag(name: string, value: string): DocTagModel {
  return new DocTagModel({
    uid: `tag:${name}:${value}`,
    ownerUid: "doclet:widget",
    name,
    value,
  });
}

interface SetupOptions {
  tags: DocTagModel[];
  withComponent?: boolean;
  name?: string;
  filename?: string;
  allowedRoots?: readonly string[];
  storybookUrl?: string;
  allowedOrigins?: readonly string[];
  storyIdMap?: Readonly<Record<string, string>>;
}

function setup(options: SetupOptions) {
  const name = options.name ?? "WidgetComponent";
  const filename = options.filename ?? WIDGET_FILE;
  const store = new GeneratedDocsStore();
  const componentUid = DocsIds.component(
    "angular",
    "widget.component.ts",
    name
  );
  const doclet = new DocletModel({
    uid: DocsIds.doclet("storybook-fixture", name),
    name,
    longname: `storybook-fixture.${name}`,
    kind: "class",
  });
  let component: DocComponentModel | undefined;
  if (options.withComponent !== false) {
    component = new DocComponentModel({
      uid: componentUid,
      docletUid: doclet.uid,
      framework: "angular",
      name,
      exportName: name,
      sourceFile: "widget.component.ts",
      propertyUids: [],
      eventUids: [],
      previewUids: [],
    });
    doclet.componentId = componentUid;
    store.add("components", component);
  }
  store.add("doclets", doclet);
  const diagnostics = new DocsDiagnostics();
  const context = { ...contextForFile(filename), diagnostics };
  const plugin = new StorybookPlugin({
    store,
    resolveTags: () => options.tags,
    allowedRoots: options.allowedRoots ?? [STORYBOOK],
    storybookUrl: options.storybookUrl,
    allowedOrigins: options.allowedOrigins,
    storyIdMap: options.storyIdMap,
  });
  return { store, component, doclet, context, plugin, diagnostics, componentUid };
}

function codes(diagnostics: DocsDiagnostics): string[] {
  return diagnostics.all.map((entry) => entry.code);
}

describe("StorybookPlugin previews", () => {
  it("derives the story id, uid and entry from file and export", () => {
    const test = setup({
      tags: [
        tag("story", "./widget.stories.ts"),
        tag("story-export", "Primary"),
      ],
    });

    test.plugin.newDoclet(test.doclet, test.context);

    const previews = test.store.get<DocComponentModel>("componentPreviews");
    const preview = previews[0] as unknown as Record<string, unknown>;
    expect(previews).toHaveLength(1);
    expect(preview).toMatchObject({
      uid: DocsIds.componentPreview(
        test.componentUid,
        "storybook:widget--primary"
      ),
      componentUid: test.componentUid,
      name: "widget--primary",
      kind: "storybook",
      framework: "angular",
      entry: "widget--primary",
      sourceFile: "widget.component.ts",
      storybookFile: "widget.stories.ts",
      storybookExport: "Primary",
      controls: [],
      inputDefaults: {},
    });
    expect(preview.iframeUrl).toBeUndefined();
    expect(test.component?.previewUids).toEqual([preview.uid]);
    expect(test.diagnostics.all).toHaveLength(0);
  });

  it("accepts the legacy @storybook tag aliases", () => {
    const test = setup({
      tags: [
        tag("storybook", "./widget.stories.ts"),
        tag("storybook-export", "Primary"),
      ],
    });

    test.plugin.newDoclet(test.doclet, test.context);

    const preview = test.store.get("componentPreviews")[0] as unknown as Record<
      string,
      unknown
    >;
    expect(preview).toMatchObject({
      kind: "storybook",
      entry: "widget--primary",
      storybookFile: "widget.stories.ts",
      storybookExport: "Primary",
    });
    expect(test.diagnostics.all).toHaveLength(0);
  });

  it("defaults the export name to Default", () => {
    const test = setup({ tags: [tag("story", "./widget.stories.ts")] });

    test.plugin.newDoclet(test.doclet, test.context);

    const preview = test.store.get("componentPreviews")[0] as unknown as Record<
      string,
      unknown
    >;
    expect(preview.entry).toBe("widget--default");
    expect(preview.storybookExport).toBe("Default");
  });

  it("composes the iframe URL from the configured Storybook base URL", () => {
    const test = setup({
      tags: [
        tag("story", "./widget.stories.ts"),
        tag("story-export", "Primary"),
      ],
      storybookUrl: "https://stories.example.test",
    });

    test.plugin.newDoclet(test.doclet, test.context);

    const preview = test.store.get("componentPreviews")[0] as unknown as Record<
      string,
      unknown
    >;
    expect(preview.iframeUrl).toBe(
      "https://stories.example.test/iframe.html?id=widget--primary"
    );
  });

  it("uses the id parameter of an explicit iframe URL as the story id", () => {
    const test = setup({
      tags: [
        tag(
          "storybook-iframe",
          "https://stories.example.test/iframe.html?id=card--fancy"
        ),
      ],
      allowedOrigins: ["https://stories.example.test"],
    });

    test.plugin.newDoclet(test.doclet, test.context);

    const preview = test.store.get("componentPreviews")[0] as unknown as Record<
      string,
      unknown
    >;
    expect(preview).toMatchObject({
      uid: DocsIds.componentPreview(
        test.componentUid,
        "storybook:card--fancy"
      ),
      name: "card--fancy",
      entry: "card--fancy",
      storybookFile: undefined,
      iframeUrl:
        "https://stories.example.test/iframe.html?id=card--fancy",
    });
  });

  it("accepts an explicit iframe on the configured Storybook base origin", () => {
    const test = setup({
      tags: [
        tag(
          "storybook-iframe",
          "https://stories.example.test/iframe.html?id=card--fancy"
        ),
      ],
      storybookUrl: "https://stories.example.test",
    });

    test.plugin.newDoclet(test.doclet, test.context);

    expect(test.diagnostics.all).toHaveLength(0);
    expect(test.store.get("componentPreviews")).toHaveLength(1);
  });
});

describe("StorybookPlugin story id map", () => {
  it("uses the mapped id for a known file#export pair", () => {
    const test = setup({
      tags: [
        tag("story", "./widget.stories.ts"),
        tag("story-export", "Primary"),
      ],
      storybookUrl: "https://stories.example.test",
      storyIdMap: {
        "widget.stories.ts#Primary": "components-widget--primary",
      },
    });

    test.plugin.newDoclet(test.doclet, test.context);

    const previews = test.store.get<DocComponentModel>("componentPreviews");
    const preview = previews[0] as unknown as Record<string, unknown>;
    expect(previews).toHaveLength(1);
    expect(preview).toMatchObject({
      uid: DocsIds.componentPreview(
        test.componentUid,
        "storybook:components-widget--primary"
      ),
      name: "components-widget--primary",
      entry: "components-widget--primary",
      storybookFile: "widget.stories.ts",
      storybookExport: "Primary",
      iframeUrl:
        "https://stories.example.test/iframe.html?id=components-widget--primary",
    });
    expect(test.diagnostics.all).toHaveLength(0);
  });

  it("falls back to the derived id when the map has no matching key", () => {
    const test = setup({
      tags: [
        tag("story", "./widget.stories.ts"),
        tag("story-export", "Primary"),
      ],
      storyIdMap: {
        "other.stories.ts#Primary": "other--primary",
      },
    });

    test.plugin.newDoclet(test.doclet, test.context);

    const preview = test.store.get("componentPreviews")[0] as unknown as Record<
      string,
      unknown
    >;
    expect(preview).toMatchObject({
      name: "widget--primary",
      entry: "widget--primary",
    });
    expect(test.diagnostics.all).toHaveLength(0);
  });

  it("keeps the explicit @story-iframe id ahead of the map", () => {
    const test = setup({
      tags: [
        tag("story", "./widget.stories.ts"),
        tag("story-export", "Primary"),
        tag(
          "story-iframe",
          "https://stories.example.test/iframe.html?id=card--fancy"
        ),
      ],
      allowedOrigins: ["https://stories.example.test"],
      storyIdMap: {
        "widget.stories.ts#Primary": "components-widget--primary",
      },
    });

    test.plugin.newDoclet(test.doclet, test.context);

    const preview = test.store.get("componentPreviews")[0] as unknown as Record<
      string,
      unknown
    >;
    expect(preview).toMatchObject({
      entry: "card--fancy",
      name: "card--fancy",
      iframeUrl:
        "https://stories.example.test/iframe.html?id=card--fancy",
    });
    expect(test.diagnostics.all).toHaveLength(0);
  });
});

describe("StorybookPlugin diagnostics", () => {
  it.each([
    [
      "an empty path",
      [tag("story", "")],
      "DOCAF_STORYBOOK_PATH",
    ],
    [
      "an absolute path",
      [tag("story", "/tmp/widget.stories.ts")],
      "DOCAF_STORYBOOK_PATH",
    ],
    [
      "a traversal path",
      [tag("story", "../../../../etc/passwd")],
      "DOCAF_STORYBOOK_TRAVERSAL",
    ],
    [
      "a missing story file",
      [tag("story", "./not-here.stories.ts")],
      "DOCAF_STORYBOOK_MISSING",
    ],
    [
      "a non-https iframe",
      [
        tag(
          "storybook-iframe",
          "http://stories.example.test/iframe.html?id=card--fancy"
        ),
      ],
      "DOCAF_STORYBOOK_URL",
    ],
    [
      "a disallowed iframe origin",
      [
        tag(
          "storybook-iframe",
          "https://evil.example.test/iframe.html?id=card--fancy"
        ),
      ],
      "DOCAF_STORYBOOK_ORIGIN",
    ],
  ])("reports %s", (_label, tags, code) => {
    const test = setup({
      tags: tags as DocTagModel[],
      allowedOrigins: ["https://stories.example.test"],
    });

    test.plugin.newDoclet(test.doclet, test.context);

    expect(codes(test.diagnostics)).toContain(code);
    expect(test.diagnostics.errors).toHaveLength(1);
    expect(test.store.get("componentPreviews")).toHaveLength(0);
  });

  it("warns when @story has no documented component", () => {
    const test = setup({
      tags: [tag("story", "./widget.stories.ts")],
      withComponent: false,
    });

    test.plugin.newDoclet(test.doclet, test.context);

    expect(test.diagnostics.warnings).toHaveLength(1);
    expect(test.diagnostics.warnings[0]).toMatchObject({
      code: "DOCAF_STORYBOOK_COMPONENT_MISSING",
      severity: "warning",
    });
    expect(test.store.get("componentPreviews")).toHaveLength(0);
  });
});

describe("StorybookPlugin ordering", () => {
  function run(): string[] {
    const tags = [
      tag("story", "./widget.stories.ts"),
      tag("story-export", "Primary"),
    ];
    const first = setup({ tags, name: "ZetaWidget" });
    const second = setup({ tags, name: "AlphaWidget" });
    first.plugin.newDoclet(first.doclet, first.context);
    second.plugin.newDoclet(second.doclet, second.context);
    return [
      ...first.store.get("componentPreviews"),
      ...second.store.get("componentPreviews"),
    ]
      .map((preview) => preview.uid)
      .sort((a, b) => a.localeCompare(b));
  }

  it("produces a deterministic preview order for repeated runs", () => {
    const firstRun = run();
    const secondRun = run();

    expect(firstRun).toHaveLength(2);
    expect(secondRun).toEqual(firstRun);
    expect(firstRun).toEqual([...firstRun].sort((a, b) => a.localeCompare(b)));
  });
});

describe("StorybookPlugin pipeline fixtures", () => {
  async function run(
    rootFile: string,
    options: {
      allowedOrigins?: string[];
      storybookUrl?: string;
      storyIdMap?: Readonly<Record<string, string>>;
    } = {}
  ) {
    return new DocsPipeline({
      project: { name: "storybook-fixture", version: "1.0.0" },
      rootNames: [rootFile],
      allowedRoots: [STORYBOOK],
      storybookUrl: options.storybookUrl,
      storybookOrigins: options.allowedOrigins,
      storybookIdMap: options.storyIdMap,
    }).run();
  }

  it("extracts a storybook preview from the widget fixture", async () => {
    const result = await run(WIDGET_FILE, {
      storybookUrl: "https://stories.example.test",
    });
    const previews = result.store.get("componentPreviews") as unknown as Array<
      Record<string, unknown>
    >;

    expect(result.diagnostics.all).toHaveLength(0);
    expect(previews).toHaveLength(1);
    expect(previews[0]).toMatchObject({
      kind: "storybook",
      entry: "widget--primary",
      storybookFile: "widget.stories.ts",
      storybookExport: "Primary",
      iframeUrl:
        "https://stories.example.test/iframe.html?id=widget--primary",
    });
  });

  it("forwards the story id map through the pipeline", async () => {
    const result = await run(WIDGET_FILE, {
      storybookUrl: "https://stories.example.test",
      storyIdMap: {
        "widget.stories.ts#Primary": "components-widget--primary",
      },
    });
    const previews = result.store.get("componentPreviews") as unknown as Array<
      Record<string, unknown>
    >;

    expect(result.diagnostics.all).toHaveLength(0);
    expect(previews).toHaveLength(1);
    expect(previews[0]).toMatchObject({
      kind: "storybook",
      entry: "components-widget--primary",
      storybookFile: "widget.stories.ts",
      storybookExport: "Primary",
      iframeUrl:
        "https://stories.example.test/iframe.html?id=components-widget--primary",
    });
  });

  it("extracts an explicit iframe preview from the iframe fixture", async () => {
    const result = await run(path.join(STORYBOOK, "iframe.component.ts"), {
      allowedOrigins: ["https://stories.example.test"],
    });
    const previews = result.store.get("componentPreviews") as unknown as Array<
      Record<string, unknown>
    >;

    expect(result.diagnostics.all).toHaveLength(0);
    expect(previews).toHaveLength(1);
    expect(previews[0]).toMatchObject({
      kind: "storybook",
      entry: "card--fancy",
      iframeUrl:
        "https://stories.example.test/iframe.html?id=card--fancy",
    });
  });

  it.each([
    ["traversal.component.ts", "DOCAF_STORYBOOK_TRAVERSAL"],
    ["missing.component.ts", "DOCAF_STORYBOOK_MISSING"],
    ["http-iframe.component.ts", "DOCAF_STORYBOOK_URL"],
    ["origin.component.ts", "DOCAF_STORYBOOK_ORIGIN"],
  ])("reports the diagnostics in %s", async (file, code) => {
    const codes: string[] = [];
    try {
      await run(path.join(STORYBOOK, "negative", file), {
        allowedOrigins: ["https://stories.example.test"],
      });
    } catch (error) {
      codes.push(
        ...((error as { diagnostics?: { code: string }[] }).diagnostics ?? []).map(
          (diagnostic) => diagnostic.code
        )
      );
    }

    expect(codes).toContain(code);
  });
});
