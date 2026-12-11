import fs from "node:fs";
import path from "node:path";
import { DocumentationCompiler } from "../../src/generator/compiler/DocumentationCompiler";
import type { DocsSnapshotV1 } from "../../src/snapshot";
import { REPO_ROOT, readJson } from "../support/harness";

const SRC_ROOT = path.join(REPO_ROOT, "src");
const STORY_ID_MAP_FILE = path.join(
  REPO_ROOT,
  ".storybook",
  "story-id-map.json"
);
const STORYBOOK_INDEX_FILE = path.join(
  REPO_ROOT,
  "storybook-static",
  "index.json"
);

interface StoryIdMapEntry {
  id: string;
  title: string;
  name: string;
}

interface StoryIdMapFile {
  storyCount: number;
  map: Record<string, StoryIdMapEntry>;
}

interface StorybookIndexFile {
  entries: Record<string, { id: string; exportName?: string }>;
}

function walk(directory: string): string[] {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const entryPath = path.join(directory, entry.name);
      return entry.isDirectory() ? walk(entryPath) : [entryPath];
    });
}

function tagValues(source: string, tag: string): string[] {
  const pattern = new RegExp(`@${tag}(?![-A-Za-z])\\s+(\\S+)`, "g");
  return [...source.matchAll(pattern)].map((match) => match[1]);
}

function storyExportValues(source: string): string[] {
  return [...source.matchAll(/@story-export\s+(\S+)/g)].map(
    (match) => match[1]
  );
}

function isNamedExport(source: string, name: string): boolean {
  return new RegExp(`export\\s+const\\s+${name}\\b`).test(source);
}

describe("@story / @story-export source metadata guard", () => {
  it("resolves every @story path and @story-export to a real named export", () => {
    const componentFiles = walk(SRC_ROOT).filter((file) =>
      file.endsWith(".component.ts")
    );
    expect(componentFiles.length).toBeGreaterThan(0);

    const problems: string[] = [];
    let componentsWithStories = 0;

    for (const componentFile of componentFiles) {
      const source = fs.readFileSync(componentFile, "utf8");
      const stories = tagValues(source, "story");
      if (stories.length === 0) continue;

      componentsWithStories += 1;
      const relativeComponent = path.relative(REPO_ROOT, componentFile);
      const exports = storyExportValues(source);

      if (stories.length !== 1) {
        problems.push(
          `${relativeComponent}: expected exactly one @story tag, found ${stories.length}`
        );
      }
      if (exports.length !== 1) {
        problems.push(
          `${relativeComponent}: expected exactly one @story-export tag, found ${exports.length}`
        );
      }

      const storyPath = path.resolve(
        path.dirname(componentFile),
        stories[0]
      );
      if (!fs.existsSync(storyPath) || !fs.statSync(storyPath).isFile()) {
        problems.push(
          `${relativeComponent}: @story "${stories[0]}" resolves to missing file ${path.relative(
            REPO_ROOT,
            storyPath
          )}`
        );
        continue;
      }

      const exportName = exports[0];
      if (!exportName) continue;
      const storySource = fs.readFileSync(storyPath, "utf8");
      if (!isNamedExport(storySource, exportName)) {
        problems.push(
          `${relativeComponent}: @story-export "${exportName}" has no "export const ${exportName}" in ${path.relative(
            REPO_ROOT,
            storyPath
          )}`
        );
      }
    }

    expect(componentsWithStories).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});

describe("@story metadata to extracted preview to story-id map resolution", () => {
  let snapshot: DocsSnapshotV1;

  beforeAll(async () => {
    const compiler = new DocumentationCompiler({
      project: { name: "@decaf-ts/docaf", version: "1.0.0" },
      rootNames: [SRC_ROOT],
    });
    snapshot = (await compiler.build()).snapshot;
  }, 300000);

  it("resolves every storybook preview through the story-id map and index", () => {
    const storyIdMap = readJson<StoryIdMapFile>(STORY_ID_MAP_FILE);
    const storybookIndex = readJson<StorybookIndexFile>(STORYBOOK_INDEX_FILE);
    const previews = snapshot.tables.componentPreviews.filter(
      (preview) => preview.kind === "storybook"
    );

    expect(previews.length).toBeGreaterThan(0);

    const problems: string[] = [];
    for (const preview of previews) {
      if (!preview.storybookFile || !preview.storybookExport) {
        problems.push(
          `${preview.uid}: storybook preview is missing storybookFile/storybookExport`
        );
        continue;
      }

      const key = `${preview.storybookFile}#${preview.storybookExport}`;
      const entry = storyIdMap.map[key];
      if (!entry) {
        problems.push(`${preview.uid}: no story-id-map entry for ${key}`);
        continue;
      }
      if (!(entry.id in storybookIndex.entries)) {
        problems.push(
          `${preview.uid}: story-id-map id "${entry.id}" for ${key} is not present in storybook-static/index.json`
        );
      }
    }

    expect(problems).toEqual([]);
  });

  it("keeps story-id-map ids in parity with storybook-static/index.json", () => {
    const storyIdMap = readJson<StoryIdMapFile>(STORY_ID_MAP_FILE);
    const storybookIndex = readJson<StorybookIndexFile>(STORYBOOK_INDEX_FILE);

    const mapIds = Object.values(storyIdMap.map)
      .map((entry) => entry.id)
      .sort();
    const indexIds = Object.keys(storybookIndex.entries).sort();

    expect(mapIds).toEqual(indexIds);
    expect(storyIdMap.storyCount).toBe(mapIds.length);
  });
});
