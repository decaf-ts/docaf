import fs from "node:fs";
import path from "node:path";
import { DocumentationCompiler } from "../../src/generator/compiler/DocumentationCompiler";
import {
  BUILTIN_GENERATOR_ORDERS,
  BuiltinComponentGenerator,
  BuiltinStorybookGenerator,
  DEFAULT_GENERATOR_REGISTRATIONS,
  instantiateGeneratorPlugins,
} from "../../src/generator/generator";
import { buildDocsPluginHost } from "../../src/plugins/host";
import type {
  DocsPluginModule,
  DocsPluginModuleLoader,
} from "../../src/plugins/types";
import { stableStringify } from "../../src/snapshot/canonical";
import {
  REPO_ROOT,
  cleanupTempDirs,
  copyFixture,
  makeTempDir,
  readJson,
  writeFile,
} from "../support/harness";

const BASELINE_SNAPSHOT = path.join(
  REPO_ROOT,
  "tests",
  "fixtures",
  "docs-baseline",
  "snapshot.json"
);
const STORYBOOK_FIXTURE = path.join(REPO_ROOT, "tests", "fixtures", "storybook");
const STORYBOOK_URL = "https://stories.example.test";
const COMPONENT_ID = "docaf-component";
const STORYBOOK_ID = "docaf-storybook";

jest.setTimeout(180000);

afterAll(() => cleanupTempDirs());

function verticalSliceProject(): string {
  const root = makeTempDir("docaf-generators-parity-");
  copyFixture("vertical-slice/src", path.join(root, "src"));
  return root;
}

function storybookProject(): string {
  const root = makeTempDir("docaf-generators-storybook-");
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
  return root;
}

interface BuildOverrides {
  project?: { name: string; version: string };
  generatorPlugins?: (typeof DEFAULT_GENERATOR_REGISTRATIONS)[number][];
  snapshot?: { id?: string; sourceRevision?: string };
}

async function buildSnapshot(root: string, overrides: BuildOverrides = {}) {
  const compiler = new DocumentationCompiler({
    project: overrides.project ?? {
      name: "@fixture/vertical-slice",
      version: "1.0.0",
    },
    rootNames: [path.join(root, "src")],
    storybookUrl: STORYBOOK_URL,
    storybookOrigins: [STORYBOOK_URL],
    ...(overrides.generatorPlugins
      ? { generatorPlugins: overrides.generatorPlugins }
      : {}),
    ...(overrides.snapshot ? { snapshot: overrides.snapshot } : {}),
  });
  return (await compiler.build()).snapshot;
}

function diagnosticCodes(error: unknown): string[] {
  return (
    (error as { diagnostics?: { code: string }[] }).diagnostics ?? []
  ).map((entry) => entry.code);
}

function diagnosticMessages(error: unknown): string {
  return (
    (error as { diagnostics?: { message: string }[] }).diagnostics ?? []
  )
    .map((entry) => entry.message)
    .join("\n");
}

function writeMissingHandlerPlugin(root: string): string {
  const directory = path.join(root, "plugins", "missing-handler");
  writeFile(
    directory,
    "package.json",
    JSON.stringify(
      {
        name: "@fixture/missing-handler",
        version: "1.0.0",
        type: "module",
        main: "./index.mjs",
        decaf: {
          plugin: {
            apiVersion: 2,
            id: "missing-handler",
            capabilities: ["generator", "docs"],
          },
        },
      },
      null,
      2
    )
  );
  writeFile(directory, "index.mjs", "export {};\n");
  return directory;
}

describe("D6 generator registration contract", () => {
  it("ships the component and storybook generators as the default registrations", () => {
    expect(DEFAULT_GENERATOR_REGISTRATIONS).toHaveLength(2);
    expect(
      DEFAULT_GENERATOR_REGISTRATIONS.map((registration) => ({
        id: registration.id,
        phase: registration.phase,
        order: registration.order,
        handler: registration.handler,
      }))
    ).toEqual([
      {
        id: COMPONENT_ID,
        phase: "new-doclet",
        order: BUILTIN_GENERATOR_ORDERS.component,
        handler: BuiltinComponentGenerator,
      },
      {
        id: STORYBOOK_ID,
        phase: "new-doclet",
        order: BUILTIN_GENERATOR_ORDERS.storybook,
        handler: BuiltinStorybookGenerator,
      },
    ]);
    expect(BUILTIN_GENERATOR_ORDERS).toEqual({ component: 200, storybook: 300 });
  });

  it("instantiates each registration with its order and only its phase hook", () => {
    class HookedGenerator {
      readonly name = "hooked";
      beforeParse(): void {
        /* noop */
      }
      newDoclet(): void {
        /* noop */
      }
      afterParse(): void {
        /* noop */
      }
    }

    const ordered = instantiateGeneratorPlugins(
      [
        {
          id: "late",
          phase: "after-parse",
          order: 300,
          handler: HookedGenerator,
        },
        {
          id: "early",
          phase: "new-doclet",
          order: 100,
          handler: HookedGenerator,
        },
      ],
      {} as never
    );

    expect(ordered.map((entry) => entry.order)).toEqual([300, 100]);
    expect(typeof ordered[0].plugin.afterParse).toBe("function");
    expect(ordered[0].plugin.newDoclet).toBeUndefined();
    expect(ordered[0].plugin.beforeParse).toBeUndefined();
    expect(typeof ordered[1].plugin.newDoclet).toBe("function");
    expect(ordered[1].plugin.afterParse).toBeUndefined();
  });

  it("fails with DOCAF_PLUGIN_GENERATOR_HANDLER_MISSING when the handler is not exported", async () => {
    const root = makeTempDir("docaf-generators-missing-handler-");
    const directory = writeMissingHandlerPlugin(root);
    const loader: DocsPluginModuleLoader = async () =>
      ({
        plugin: {
          id: "missing-handler",
          setup(context: {
            registry: {
              registerGenerator: (contribution: unknown) => void;
            };
          }) {
            context.registry.registerGenerator({
              kind: "generator",
              id: "missing-handler.generator",
              phase: "new-doclet",
              handler: "NotExportedHandler",
              order: 200,
            });
          },
        },
      }) as unknown as DocsPluginModule;

    try {
      await buildDocsPluginHost({
        root,
        allowlist: [directory],
        snapshotDirectory: path.join(root, ".decaf-docs"),
        catalogPath: path.join(root, ".decaf-docs", "plugins.json"),
        loader,
      });
      throw new Error("expected the plugin host to reject a missing handler");
    } catch (error) {
      expect(diagnosticCodes(error)).toContain(
        "DOCAF_PLUGIN_GENERATOR_HANDLER_MISSING"
      );
      expect(diagnosticMessages(error)).toContain("NotExportedHandler");
      expect(diagnosticMessages(error)).toContain("missing-handler");
    }
  });
});

describe("D6 default pipeline parity", () => {
  it("matches the committed D0 baseline tables when generatorPlugins is undefined", async () => {
    const root = verticalSliceProject();
    const baseline = readJson<{ tables: Record<string, unknown> }>(
      BASELINE_SNAPSHOT
    );

    const snapshot = await buildSnapshot(root, {
      snapshot: { id: "d0-zero-plugin", sourceRevision: "d0-baseline" },
    });

    expect(stableStringify(snapshot.tables)).toBe(
      stableStringify(baseline.tables)
    );
  });

  it("matches the explicit DEFAULT_GENERATOR_REGISTRATIONS extraction", async () => {
    const root = storybookProject();
    const defaultSnapshot = await buildSnapshot(root, {
      project: { name: "storybook-fixture", version: "1.0.0" },
    });
    const explicitSnapshot = await buildSnapshot(storybookProject(), {
      project: { name: "storybook-fixture", version: "1.0.0" },
      generatorPlugins: [...DEFAULT_GENERATOR_REGISTRATIONS],
    });

    expect(stableStringify(defaultSnapshot.tables)).toBe(
      stableStringify(explicitSnapshot.tables)
    );
  });

  it("extracts a component plus native and storybook previews by default", async () => {
    const root = storybookProject();
    const snapshot = await buildSnapshot(root, {
      project: { name: "storybook-fixture", version: "1.0.0" },
    });
    const kinds = snapshot.tables.componentPreviews.map(
      (preview) => preview.kind
    );

    expect(snapshot.tables.components).toHaveLength(1);
    expect(kinds).toContain("storybook");
    expect(kinds).toContain("native");
  });
});

describe("D6 generator disable switch", () => {
  it("extracts no components or previews when generatorPlugins is an explicit []", async () => {
    const root = storybookProject();
    const snapshot = await buildSnapshot(root, {
      project: { name: "storybook-fixture", version: "1.0.0" },
      generatorPlugins: [],
    });

    expect(snapshot.tables.doclets.length).toBeGreaterThan(0);
    expect(snapshot.tables.components).toHaveLength(0);
    expect(snapshot.tables.componentProperties).toHaveLength(0);
    expect(snapshot.tables.componentPreviews).toHaveLength(0);
  });

  it("removes only the storybook preview when the storybook generator is dropped", async () => {
    const root = storybookProject();
    const snapshot = await buildSnapshot(root, {
      project: { name: "storybook-fixture", version: "1.0.0" },
      generatorPlugins: DEFAULT_GENERATOR_REGISTRATIONS.filter(
        (registration) => registration.id !== STORYBOOK_ID
      ),
    });
    const kinds = snapshot.tables.componentPreviews.map(
      (preview) => preview.kind
    );

    expect(snapshot.tables.components).toHaveLength(1);
    expect(kinds).toContain("native");
    expect(kinds).not.toContain("storybook");
  });

  it("removes component extraction when the component generator is dropped", async () => {
    const root = storybookProject();
    const snapshot = await buildSnapshot(root, {
      project: { name: "storybook-fixture", version: "1.0.0" },
      generatorPlugins: DEFAULT_GENERATOR_REGISTRATIONS.filter(
        (registration) => registration.id !== COMPONENT_ID
      ),
    });

    expect(snapshot.tables.components).toHaveLength(0);
    expect(snapshot.tables.componentPreviews).toHaveLength(0);
  });
});
