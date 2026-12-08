import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import {
  isPluginPathSpec,
  resolveDocsPluginPackage,
  resolveDocsPluginPackages,
  sha256File,
  splitNpmPackageSpec,
} from "../../src/plugins/resolver";
import { cleanupTempDirs, makeTempDir, writeFile } from "../support/harness";

interface DiagnosticShape {
  code: string;
  message: string;
}

function codesOf(error: unknown): string[] {
  return (
    (error as { diagnostics?: DiagnosticShape[] }).diagnostics ?? []
  ).map((entry) => entry.code);
}

function messagesOf(error: unknown): string {
  return ((error as { diagnostics?: DiagnosticShape[] }).diagnostics ?? [])
    .map((entry) => entry.message)
    .join("\n");
}

function expectPluginFailure(action: () => unknown, code: string): string {
  try {
    action();
  } catch (error) {
    expect(codesOf(error)).toContain(code);
    return messagesOf(error);
  }
  throw new Error(`expected plugin resolution to fail with ${code}`);
}

interface PluginManifestInput {
  name?: string;
  version?: string;
  decaf?: Record<string, unknown>;
  main?: string;
  exports?: unknown;
}

function writePlugin(
  directory: string,
  manifest: PluginManifestInput,
  entryBody = "export const marker = true;\n"
): string {
  writeFile(
    directory,
    "package.json",
    JSON.stringify(
      {
        name: manifest.name ?? "@fixture/plugin",
        version: manifest.version ?? "1.0.0",
        type: "module",
        ...(manifest.main ? { main: manifest.main } : {}),
        ...(manifest.exports ? { exports: manifest.exports } : {}),
        ...(manifest.decaf ? { decaf: manifest.decaf } : {}),
      },
      null,
      2
    )
  );
  writeFile(directory, "index.mjs", entryBody);
  return directory;
}

function validManifest(
  overrides: Record<string, unknown> = {}
): PluginManifestInput {
  return {
    name: "@fixture/valid-plugin",
    version: "1.0.0",
    decaf: {
      plugin: {
        apiVersion: 2,
        id: "valid-fixture",
        capabilities: ["panels"],
        ...overrides,
      },
    },
  };
}

afterAll(() => cleanupTempDirs());

describe("plugin spec classification", () => {
  it("recognises path-shaped specs and rejects bare npm names", () => {
    for (const spec of [
      "./plugins/demo",
      "../plugins/demo",
      "/opt/plugins/demo",
      "file:./plugins/demo",
      "~/plugins/demo",
      "packages/demo",
      "C:\\plugins\\demo",
    ]) {
      expect(isPluginPathSpec(spec)).toBe(true);
    }
    for (const spec of ["demo", "@scope/demo", "demo@1.2.3", "@scope/demo@^2"]) {
      expect(isPluginPathSpec(spec)).toBe(false);
    }
  });

  it("splits scoped and unscoped npm specs into name and range", () => {
    expect(splitNpmPackageSpec("demo")).toEqual({ name: "demo" });
    expect(splitNpmPackageSpec("demo@1.2.3")).toEqual({
      name: "demo",
      range: "1.2.3",
    });
    expect(splitNpmPackageSpec("@scope/demo")).toEqual({
      name: "@scope/demo",
    });
    expect(splitNpmPackageSpec("@scope/demo@^2")).toEqual({
      name: "@scope/demo",
      range: "^2",
    });
  });
});

describe("resolveDocsPluginPackage (manifest + entry)", () => {
  it("accepts a valid decaf.plugin manifest and hashes the entry", () => {
    const root = makeTempDir("docaf-plugins-resolver-valid-");
    const directory = writePlugin(root, validManifest({ entry: "./index.mjs" }));

    const plugin = resolveDocsPluginPackage(root, directory);

    expect(plugin.packageName).toBe("@fixture/valid-plugin");
    expect(plugin.packageVersion).toBe("1.0.0");
    expect(plugin.manifest).toMatchObject({
      id: "valid-fixture",
      apiVersion: 2,
      capabilities: ["panels"],
    });
    expect(plugin.entryRelativePath).toBe("index.mjs");
    expect(plugin.entrySha256).toBe(sha256File(path.join(directory, "index.mjs")));
    expect(plugin.entrySha256).toBe(
      createHash("sha256")
        .update(fs.readFileSync(path.join(directory, "index.mjs")))
        .digest("hex")
    );
  });

  it("falls back to main when decaf.plugin.entry is absent", () => {
    const root = makeTempDir("docaf-plugins-resolver-main-");
    const directory = writePlugin(root, {
      ...validManifest(),
      main: "./main.mjs",
    });
    writeFile(directory, "main.mjs", "export const viaMain = true;\n");

    const plugin = resolveDocsPluginPackage(root, directory);

    expect(plugin.entryRelativePath).toBe("main.mjs");
  });

  it("falls back to exports['.'] when entry and main are absent", () => {
    const root = makeTempDir("docaf-plugins-resolver-exports-");
    const directory = writePlugin(root, {
      ...validManifest(),
      exports: { ".": { import: "./exported.mjs" } },
    });
    writeFile(directory, "exported.mjs", "export const viaExports = true;\n");

    const plugin = resolveDocsPluginPackage(root, directory);

    expect(plugin.entryRelativePath).toBe("exported.mjs");
  });

  it("rejects an old-key-only manifest naming decaf.plugin", () => {
    const root = makeTempDir("docaf-plugins-resolver-old-key-");
    const directory = writePlugin(root, {
      name: "@fixture/old-key",
      version: "1.0.0",
      decaf: {
        harness: {
          plugin: { apiVersion: 2, id: "old-key-fixture" },
        },
      },
    });

    const message = expectPluginFailure(
      () => resolveDocsPluginPackage(root, directory),
      "DOCAF_PLUGIN_MANIFEST_INVALID"
    );
    expect(message).toContain("decaf.plugin");
  });

  it("rejects an invalid manifest clearly", () => {
    const root = makeTempDir("docaf-plugins-resolver-invalid-");
    const directory = writePlugin(
      root,
      validManifest({ apiVersion: 99, id: "unsupported-version" })
    );

    const message = expectPluginFailure(
      () => resolveDocsPluginPackage(root, directory),
      "DOCAF_PLUGIN_MANIFEST_INVALID"
    );
    expect(message.toLowerCase()).toContain("api");
  });

  it("rejects a plugin with no entry, main or exports", () => {
    const root = makeTempDir("docaf-plugins-resolver-no-entry-");
    const directory = writePlugin(root, validManifest());

    expectPluginFailure(
      () => resolveDocsPluginPackage(root, directory),
      "DOCAF_PLUGIN_ENTRY_MISSING"
    );
  });

  it("rejects a declared entry that does not exist", () => {
    const root = makeTempDir("docaf-plugins-resolver-missing-entry-");
    const directory = writePlugin(root, validManifest({ entry: "./missing.mjs" }));

    expectPluginFailure(
      () => resolveDocsPluginPackage(root, directory),
      "DOCAF_PLUGIN_ENTRY_MISSING"
    );
  });

  it("rejects an entry that escapes the plugin package", () => {
    const root = makeTempDir("docaf-plugins-resolver-escape-");
    const directory = writePlugin(root, validManifest({ entry: "../outside.mjs" }));
    writeFile(path.dirname(directory), "outside.mjs", "export {};\n");

    expectPluginFailure(
      () => resolveDocsPluginPackage(root, directory),
      "DOCAF_PLUGIN_ENTRY_INVALID"
    );
  });

  it("rejects a missing package path", () => {
    const root = makeTempDir("docaf-plugins-resolver-missing-package-");

    expectPluginFailure(
      () => resolveDocsPluginPackage(root, path.join(root, "absent")),
      "DOCAF_PLUGIN_PACKAGE_NOT_FOUND"
    );
  });

  it("rejects a package whose package.json is unreadable", () => {
    const root = makeTempDir("docaf-plugins-resolver-unreadable-");
    const directory = path.join(root, "broken");
    writeFile(directory, "package.json", "{ not json");
    writeFile(directory, "index.mjs", "export {};\n");

    expectPluginFailure(
      () => resolveDocsPluginPackage(root, directory),
      "DOCAF_PLUGIN_MANIFEST_UNREADABLE"
    );
  });

  it("rejects an empty spec", () => {
    const root = makeTempDir("docaf-plugins-resolver-empty-");

    expectPluginFailure(
      () => resolveDocsPluginPackage(root, "   "),
      "DOCAF_PLUGIN_SPEC_INVALID"
    );
  });
});

describe("resolveDocsPluginPackage (npm allowlist only)", () => {
  function installPackage(
    root: string,
    name: string,
    manifest: PluginManifestInput,
    entryBody = "export const marker = true;\n"
  ): string {
    const directory = path.join(root, "node_modules", ...name.split("/"));
    writeFile(
      directory,
      "package.json",
      JSON.stringify({ name, version: "2.0.0", type: "module", ...manifest })
    );
    writeFile(directory, "index.mjs", entryBody);
    return directory;
  }

  it("resolves an explicitly listed node_modules package", () => {
    const root = makeTempDir("docaf-plugins-resolver-npm-");
    writeFile(root, "package.json", JSON.stringify({ name: "consumer" }));
    const installed = installPackage(root, "@scope/listed-plugin", {
      decaf: { plugin: { apiVersion: 2, id: "listed-plugin" } },
      main: "./index.mjs",
    });

    const plugin = resolveDocsPluginPackage(root, "@scope/listed-plugin");

    expect(plugin.packageDir).toBe(installed);
    expect(plugin.packageName).toBe("@scope/listed-plugin");
    expect(plugin.manifest.id).toBe("listed-plugin");
  });

  it("ignores installed-but-unlisted packages", () => {
    const root = makeTempDir("docaf-plugins-resolver-unlisted-");
    writeFile(root, "package.json", JSON.stringify({ name: "consumer" }));
    installPackage(root, "listed-plugin", {
      decaf: { plugin: { apiVersion: 2, id: "listed-plugin" } },
      main: "./index.mjs",
    });
    installPackage(root, "unlisted-plugin", {
      decaf: { plugin: { apiVersion: 2, id: "unlisted-plugin" } },
      main: "./index.mjs",
    });

    const plugins = resolveDocsPluginPackages(root, ["listed-plugin"]);

    expect(plugins.map((plugin) => plugin.manifest.id)).toEqual([
      "listed-plugin",
    ]);
  });

  it("fails when a named npm package is not installed", () => {
    const root = makeTempDir("docaf-plugins-resolver-not-installed-");
    writeFile(root, "package.json", JSON.stringify({ name: "consumer" }));

    expectPluginFailure(
      () => resolveDocsPluginPackage(root, "@scope/absent-plugin"),
      "DOCAF_PLUGIN_PACKAGE_NOT_FOUND"
    );
  });
});
