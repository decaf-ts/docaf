import fs from "node:fs";
import path from "node:path";
import { DocumentationCompiler } from "../../src/generator/compiler/DocumentationCompiler";
import {
  DocsCodecs,
  validateDocsSnapshot,
  type DocsSnapshotV1,
} from "../../src/snapshot";
import { cleanupTempDirs, makeTempDir } from "../support/harness";

const FIXTURES = path.resolve(__dirname, "../fixtures");
const STORYBOOK_URL = "https://stories.example.test";

function storybookProject(prefix: string): string {
  const root = makeTempDir(prefix);
  const source = path.join(root, "src");
  fs.mkdirSync(source, { recursive: true });
  for (const file of [
    "decorators.ts",
    "widget.component.ts",
    "widget.stories.ts",
  ]) {
    fs.copyFileSync(
      path.join(FIXTURES, "storybook", file),
      path.join(source, file)
    );
  }
  return root;
}

async function buildSnapshot(root: string): Promise<DocsSnapshotV1> {
  const compiler = new DocumentationCompiler({
    project: { name: "storybook-fixture", version: "1.0.0" },
    rootNames: [path.join(root, "src")],
    storybookUrl: STORYBOOK_URL,
    storybookOrigins: [STORYBOOK_URL],
  });
  return (await compiler.build()).snapshot;
}

afterAll(() => cleanupTempDirs());

describe("storybook snapshot round-trip", () => {
  it(
    "exports a storybook preview with its fields and a native preview",
    async () => {
      const root = storybookProject("docaf-storybook-snapshot-");
      const snapshot = await buildSnapshot(root);

      expect(() => validateDocsSnapshot(snapshot)).not.toThrow();

      const previews = snapshot.tables.componentPreviews;
      const storybook = previews.find((preview) => preview.kind === "storybook");
      expect(storybook).toBeDefined();
      expect(storybook).toMatchObject({
        name: "widget--primary",
        kind: "storybook",
        framework: "angular",
        entry: "widget--primary",
        storybookFile: "widget.stories.ts",
        storybookExport: "Primary",
        iframeUrl: `${STORYBOOK_URL}/iframe.html?id=widget--primary`,
        controls: [],
        inputDefaults: {},
      });

      const component = snapshot.tables.components.find(
        (candidate) => candidate.uid === storybook!.componentUid
      );
      expect(component).toBeDefined();
      expect(component!.previewUids).toEqual(
        expect.arrayContaining([storybook!.uid])
      );
      expect(
        previews.some(
          (preview) =>
            preview.componentUid === storybook!.componentUid &&
            preview.kind === "native"
        )
      ).toBe(true);
    },
    120000
  );

  it("round-trips the storybook preview through the codec", async () => {
    const root = storybookProject("docaf-storybook-codec-");
    const snapshot = await buildSnapshot(root);
    const storybook = snapshot.tables.componentPreviews.find(
      (preview) => preview.kind === "storybook"
    );
    if (!storybook) throw new Error("Missing storybook preview record");

    const decoded = DocsCodecs.componentPreviews.decode(storybook);
    expect(decoded.storybookFile).toBe("widget.stories.ts");
    expect(decoded.storybookExport).toBe("Primary");
    expect(decoded.iframeUrl).toBe(
      `${STORYBOOK_URL}/iframe.html?id=widget--primary`
    );
    expect(decoded.kind).toBe("storybook");
    expect(DocsCodecs.componentPreviews.encode(decoded)).toEqual(storybook);
  }, 120000);
});
