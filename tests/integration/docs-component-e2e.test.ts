import fs from "node:fs";
import path from "node:path";
import { AngularDocsBuildTarget } from "../../src/build/AngularDocsBuildTarget";
import type { DocsBuildContext } from "../../src/build/DocsBuildTarget";
import { DocsCliOrchestrator } from "../../src/cli/orchestrator";
import { resolveDocsConfig } from "../../src/cli/config";
import type {
  DocsCliOptions,
  ResolvedDocsConfig,
} from "../../src/cli/types";
import { DocumentationCompiler } from "../../src/generator/compiler/DocumentationCompiler";
import type { DocsSnapshotV1 } from "../../src/snapshot";
import {
  REPO_ROOT,
  cleanupTempDirs,
  makeTempDir,
} from "../support/harness";

const FIXTURES = path.resolve(__dirname, "../fixtures");
const STORYBOOK_URL = "https://stories.example.test";

const REPOSITORY_DOCS_ARGS = {
  cwd: REPO_ROOT,
  tsconfig: "./tsconfig.json",
  include: ["src/**/*.ts"],
  exclude: ["**/*.spec.ts", "**/*.test.ts", "**/*.d.ts"],
  renderer: "angular",
  output: "./docs",
  baseHref: "./",
  configuration: "production",
} satisfies DocsCliOptions;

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

async function buildFixtureSnapshot(root: string): Promise<DocsSnapshotV1> {
  const compiler = new DocumentationCompiler({
    project: { name: "storybook-fixture", version: "1.0.0" },
    rootNames: [path.join(root, "src")],
    storybookUrl: STORYBOOK_URL,
    storybookOrigins: [STORYBOOK_URL],
  });
  return (await compiler.build()).snapshot;
}

afterAll(() => cleanupTempDirs());

describe("@component self-hosted end-to-end", () => {
  it(
    "extracts component properties and previews from the repository sources",
    async () => {
      const config: ResolvedDocsConfig = resolveDocsConfig(
        REPOSITORY_DOCS_ARGS
      );
      const directory = makeTempDir("docaf-selfhosted-components-");
      config.storage = {
        snapshotDirectory: directory,
        snapshotPath: path.join(directory, "snapshot.json"),
        manifestPath: path.join(directory, "build-cache.json"),
      };

      const summary = await new DocsCliOrchestrator(config).snapshot();

      expect(summary.counts.componentProperties).toBeGreaterThan(0);
      expect(summary.counts.componentPreviews).toBeGreaterThan(0);
    },
    240000
  );
});

describe("@component Angular build target preview registry", () => {
  it(
    "registers native previews but skips storybook previews",
    async () => {
      const root = storybookProject("docaf-storybook-registry-");
      const snapshot = await buildFixtureSnapshot(root);
      const snapshotPath = path.join(root, "snapshot.json");
      fs.writeFileSync(snapshotPath, JSON.stringify(snapshot));

      const storybook = snapshot.tables.componentPreviews.find(
        (preview) => preview.kind === "storybook"
      );
      const native = snapshot.tables.componentPreviews.find(
        (preview) =>
          preview.kind !== "storybook" &&
          preview.componentUid === storybook?.componentUid
      );
      const component = snapshot.tables.components.find(
        (candidate) => candidate.uid === storybook?.componentUid
      );
      expect(storybook).toBeDefined();
      expect(native).toBeDefined();
      expect(component).toBeDefined();

      const context: DocsBuildContext = {
        projectRoot: root,
        outputDirectory: path.join(root, "out"),
        snapshotPath,
        config: {
          project: { name: "storybook-fixture", version: "1.0.0" },
          output: { baseHref: "/" },
        },
        components: [],
        previews: [],
        layouts: [],
      };
      const target = new AngularDocsBuildTarget({
        packageRoot: REPO_ROOT,
        configuration: "development",
      });

      await target.prepare(context);

      const registry = fs.readFileSync(
        path.join(
          context.outputDirectory,
          ".docaf-angular-app",
          "src",
          "app",
          "preview-registry.ts"
        ),
        "utf8"
      );

      expect(registry).toContain(JSON.stringify(component!.uid));
      expect(registry).toContain(JSON.stringify(native!.uid));
      expect(registry).not.toContain(JSON.stringify(storybook!.uid));
      expect(registry).not.toContain(JSON.stringify(storybook!.entry));
    },
    120000
  );
});
