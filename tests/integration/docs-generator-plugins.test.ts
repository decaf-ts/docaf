import fs from "node:fs";
import path from "node:path";
import {
  cleanupTempDirs,
  makeTempDir,
  readJson,
  runDocsCli,
  writeFile,
} from "../support/harness";

const STORYBOOK_FIXTURE = path.resolve(
  __dirname,
  "../fixtures/storybook"
);
const STORYBOOK_URL = "https://stories.example.test";
const DEFAULT_PLUGIN_IDS = ["docaf-component", "docaf-storybook"];
const DISABLE_COMPONENT = "!@decaf-ts/docaf-plugin-component";
const DISABLE_STORYBOOK = "!@decaf-ts/docaf-plugin-storybook";

const TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      skipLibCheck: true,
    },
    include: ["src/**/*.ts"],
  },
  null,
  2
);

interface GeneratorContributionShape {
  kind: string;
  id: string;
  pluginId?: string;
  phase?: string;
  handler?: string;
  order?: number;
}

interface PluginCatalogShape {
  plugins: {
    id: string;
    contributions: GeneratorContributionShape[];
  }[];
}

interface SnapshotShape {
  tables: {
    doclets: unknown[];
    components: unknown[];
    componentPreviews: { kind: string }[];
  };
}

jest.setTimeout(180000);

afterAll(() => cleanupTempDirs());

function makeProject(prefix: string): string {
  const root = makeTempDir(prefix);
  const source = path.join(root, "src");
  fs.mkdirSync(source, { recursive: true });
  for (const file of [
    "decorators.ts",
    "widget.component.ts",
    "widget.stories.ts",
  ]) {
    fs.copyFileSync(
      path.join(STORYBOOK_FIXTURE, file),
      path.join(source, file)
    );
  }
  writeFile(root, "tsconfig.json", TSCONFIG);
  writeFile(
    root,
    "package.json",
    JSON.stringify({ name: "docaf-generator-plugins-fixture", version: "1.0.0" })
  );
  return root;
}

function snapshot(
  root: string,
  extraArgs: readonly string[] = []
): { snapshotPath: string; pluginsPath: string } {
  const result = runDocsCli(
    [
      "snapshot",
      "--tsconfig",
      "./tsconfig.json",
      "--include",
      "src/**/*.ts",
      "--snapshot-dir",
      "./.decaf-docs",
      "--storybook-url",
      STORYBOOK_URL,
      ...extraArgs,
    ],
    { cwd: root }
  );
  if (result.status !== 0) {
    throw new Error(
      `docaf snapshot failed with status ${result.status}\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`
    );
  }
  return {
    snapshotPath: path.join(root, ".decaf-docs", "snapshot.json"),
    pluginsPath: path.join(root, ".decaf-docs", "plugins.json"),
  };
}

function readCatalog(pluginsPath: string): PluginCatalogShape {
  return readJson<PluginCatalogShape>(pluginsPath);
}

function readSnapshot(snapshotPath: string): SnapshotShape {
  return readJson<SnapshotShape>(snapshotPath);
}

function generatorOf(
  catalog: PluginCatalogShape,
  id: string
): GeneratorContributionShape {
  const entry = catalog.plugins.find((plugin) => plugin.id === id);
  if (!entry) throw new Error(`catalog is missing plugin "${id}"`);
  const generators = entry.contributions.filter(
    (contribution) => contribution.kind === "generator"
  );
  expect(generators).toHaveLength(1);
  return generators[0];
}

describe("D6 default generator plugins through the built CLI", () => {
  it("loads both packages through the allowlist with new-doclet generator handlers", () => {
    const root = makeProject("docaf-generator-plugins-default-");
    const { snapshotPath, pluginsPath } = snapshot(root);

    const catalog = readCatalog(pluginsPath);
    expect(catalog.plugins.map((plugin) => plugin.id).sort()).toEqual(
      [...DEFAULT_PLUGIN_IDS].sort()
    );

    const component = generatorOf(catalog, "docaf-component");
    expect(component).toMatchObject({
      id: "docaf-component.generator",
      pluginId: "docaf-component",
      phase: "new-doclet",
      handler: "ComponentGenerator",
      order: 200,
    });

    const storybook = generatorOf(catalog, "docaf-storybook");
    expect(storybook).toMatchObject({
      id: "docaf-storybook.generator",
      pluginId: "docaf-storybook",
      phase: "new-doclet",
      handler: "StorybookGenerator",
      order: 300,
    });

    const snapshotData = readSnapshot(snapshotPath);
    const kinds = snapshotData.tables.componentPreviews.map(
      (preview) => preview.kind
    );
    expect(snapshotData.tables.components).toHaveLength(1);
    expect(kinds).toContain("native");
    expect(kinds).toContain("storybook");

    const list = runDocsCli(["plugin", "list", "--json"], { cwd: root });
    expect(list.status).toBe(0);
    const parsed = JSON.parse(list.stdout) as {
      plugins: { id: string }[];
      errors: string[];
    };
    expect(parsed.errors).toEqual([]);
    expect(parsed.plugins.map((plugin) => plugin.id).sort()).toEqual(
      [...DEFAULT_PLUGIN_IDS].sort()
    );
  });

  it("removes only the storybook contribution when it is disabled with !", () => {
    const root = makeProject("docaf-generator-plugins-no-storybook-");
    const { snapshotPath, pluginsPath } = snapshot(root, [
      "--plugin",
      DISABLE_STORYBOOK,
    ]);

    const catalog = readCatalog(pluginsPath);
    expect(catalog.plugins.map((plugin) => plugin.id)).toEqual([
      "docaf-component",
    ]);

    const snapshotData = readSnapshot(snapshotPath);
    const kinds = snapshotData.tables.componentPreviews.map(
      (preview) => preview.kind
    );
    expect(snapshotData.tables.components).toHaveLength(1);
    expect(kinds).toContain("native");
    expect(kinds).not.toContain("storybook");
  });

  it("removes only the component contribution when it is disabled with !", () => {
    const root = makeProject("docaf-generator-plugins-no-component-");
    const { snapshotPath, pluginsPath } = snapshot(root, [
      "--plugin",
      DISABLE_COMPONENT,
    ]);

    const catalog = readCatalog(pluginsPath);
    expect(catalog.plugins.map((plugin) => plugin.id)).toEqual([
      "docaf-storybook",
    ]);

    const snapshotData = readSnapshot(snapshotPath);
    expect(snapshotData.tables.components).toHaveLength(0);
    expect(snapshotData.tables.componentPreviews).toHaveLength(0);
  });

  it("writes no plugins.json and extracts no components when both are disabled", () => {
    const root = makeProject("docaf-generator-plugins-none-");
    const { snapshotPath, pluginsPath } = snapshot(root, [
      "--plugin",
      DISABLE_COMPONENT,
      "--plugin",
      DISABLE_STORYBOOK,
    ]);

    expect(fs.existsSync(pluginsPath)).toBe(false);

    const snapshotData = readSnapshot(snapshotPath);
    expect(snapshotData.tables.doclets.length).toBeGreaterThan(0);
    expect(snapshotData.tables.components).toHaveLength(0);
    expect(snapshotData.tables.componentPreviews).toHaveLength(0);
  });

  it("never auto-discovers an installed but unlisted plugin package", () => {
    const root = makeProject("docaf-generator-plugins-unlisted-");
    const sentinel = path.join(root, "unlisted-loaded.sentinel");
    const installed = path.join(root, "node_modules", "docaf-plugin-shadow");
    writeFile(
      installed,
      "package.json",
      JSON.stringify({
        name: "docaf-plugin-shadow",
        version: "1.0.0",
        type: "module",
        main: "./index.mjs",
        decaf: {
          plugin: {
            apiVersion: 2,
            id: "shadow-plugin",
            capabilities: ["generator", "docs"],
          },
        },
      })
    );
    writeFile(
      installed,
      "index.mjs",
      `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(
        sentinel
      )}, "loaded");\nexport const plugin = { id: "shadow-plugin" };\n`
    );

    const { pluginsPath } = snapshot(root);
    const catalog = readCatalog(pluginsPath);

    expect(catalog.plugins.map((plugin) => plugin.id).sort()).toEqual(
      [...DEFAULT_PLUGIN_IDS].sort()
    );
    expect(fs.existsSync(sentinel)).toBe(false);
  });
});
