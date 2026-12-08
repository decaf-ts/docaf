import fs from "node:fs";
import path from "node:path";
import { parsePluginManifest } from "@decaf-ts/ui-decorators/plugin";
import { buildDocsPluginHost } from "../../src/plugins/host";
import { resolveHostPluginVersions } from "../../src/plugins/peer";
import { resolveDocsPluginPackage } from "../../src/plugins/resolver";
import { scaffoldPlugin } from "../../src/plugins/scaffold";
import { REPO_ROOT, runDocsCli } from "../support/harness";

const SCRATCH_ROOT = path.join(REPO_ROOT, "tmp");
const DEFAULT_PLUGIN_IDS = ["docaf-component", "docaf-storybook"];
const scratchDirectories: string[] = [];

interface DiagnosticShape {
  code: string;
  message: string;
}

interface ListedPlugin {
  spec: string;
  id: string;
  packageName: string;
  version: string;
  apiVersion: number;
  capabilities: string[];
  entry: string;
}

interface PluginListOutput {
  plugins: ListedPlugin[];
  errors: string[];
}

function makeScratch(prefix: string): string {
  fs.mkdirSync(SCRATCH_ROOT, { recursive: true });
  const directory = fs.mkdtempSync(path.join(SCRATCH_ROOT, prefix));
  scratchDirectories.push(directory);
  return directory;
}

function writeFile(root: string, relative: string, content: string): string {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
  return file;
}

function readJson<T = unknown>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function diagnosticsOf(error: unknown): DiagnosticShape[] {
  return (
    (error as { diagnostics?: DiagnosticShape[] }).diagnostics ?? []
  );
}

function codesOf(error: unknown): string[] {
  return diagnosticsOf(error).map((entry) => entry.code);
}

function messagesOf(error: unknown): string {
  return diagnosticsOf(error)
    .map((entry) => entry.message)
    .join("\n");
}

async function expectHostFailure(
  promise: Promise<unknown>,
  code: string
): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(codesOf(error)).toContain(code);
    return messagesOf(error);
  }
  throw new Error(`expected plugin host to fail with ${code}`);
}

function listFiles(root: string, prefix = ""): string[] {
  const files: string[] = [];
  if (!fs.existsSync(root)) return files;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(absolute, relative));
    else files.push(relative);
  }
  return files;
}

function writeInstalledPlugin(
  consumer: string,
  packageName: string,
  id: string,
  sentinel: string
): void {
  const directory = path.join(consumer, "node_modules", packageName);
  writeFile(
    directory,
    "package.json",
    JSON.stringify(
      {
        name: packageName,
        version: "1.4.0",
        type: "module",
        main: "./index.mjs",
        decaf: {
          plugin: {
            apiVersion: 2,
            id,
            capabilities: ["panels", "pages"],
            entry: "./index.mjs",
          },
        },
      },
      null,
      2
    )
  );
  writeFile(
    directory,
    "index.mjs",
    `import fs from "node:fs";\nfs.writeFileSync(${JSON.stringify(
      sentinel
    )}, "loaded");\nexport const plugin = { id: ${JSON.stringify(id)} };\n`
  );
}

afterAll(() => {
  for (const directory of scratchDirectories) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("docaf plugin scaffold", () => {
  it("emits a deterministic package with a valid apiVersion 2 manifest", () => {
    const first = makeScratch("docaf-scaffold-det-a-");
    const second = makeScratch("docaf-scaffold-det-b-");
    const options = {
      id: "acme-panel",
      docafPackageRoot: REPO_ROOT,
    };

    const resultA = scaffoldPlugin({ ...options, root: first });
    const resultB = scaffoldPlugin({ ...options, root: second });

    expect(resultA.pluginId).toBe("acme-panel");
    expect(resultA.packageName).toBe("docaf-plugin-acme-panel");
    expect(resultA.files).toEqual([
      "package.json",
      "index.ts",
      "assets/acme-panel.css",
      "assets/acme-panel.en.json",
      "README.md",
    ]);
    expect(resultB.files).toEqual(resultA.files);

    for (const relative of resultA.files) {
      const left = fs.readFileSync(path.join(resultA.directory, relative));
      const right = fs.readFileSync(path.join(resultB.directory, relative));
      expect(right.equals(left)).toBe(true);
    }

    const raw = readJson<Record<string, unknown>>(
      path.join(resultA.directory, "package.json")
    );
    const manifest = parsePluginManifest(raw);
    expect(manifest.id).toBe("acme-panel");
    expect(manifest.apiVersion).toBe(2);
    expect(manifest.capabilities).toEqual([
      "panels",
      "pages",
      "theme",
      "i18n",
      "generator",
      "docs",
    ]);

    const peers = raw.peerDependencies as Record<string, string>;
    expect(peers["@angular/core"]).toMatch(/^\^\d+\.\d+\.0$/);
    expect(peers["@decaf-ts/ui-decorators"]).toMatch(/^\^\d+\.\d+\.0$/);
    expect(peers["@decaf-ts/integrations"]).toMatch(/^\^\d+\.\d+\.0$/);

    const host = resolveHostPluginVersions(REPO_ROOT);
    expect(host.angular).toBeDefined();
    const [major, minor] = (host.angular as string).split(".");
    expect(peers["@angular/core"]).toBe(`^${major}.${minor}.0`);

    expect(fs.existsSync(path.join(resultA.directory, "index.ts"))).toBe(true);
    expect(
      fs.existsSync(
        path.join(resultA.directory, "assets", "acme-panel.css")
      )
    ).toBe(true);
    expect(
      fs.existsSync(
        path.join(resultA.directory, "assets", "acme-panel.en.json")
      )
    ).toBe(true);

    const resolved = resolveDocsPluginPackage(first, "./plugins/acme-panel");
    expect(resolved.manifest.apiVersion).toBe(2);
    expect(resolved.packageName).toBe("docaf-plugin-acme-panel");
    expect(resolved.entryRelativePath).toBe("index.ts");
  });

  it("fails clearly when the scaffolded Angular peer range excludes the host", async () => {
    const root = makeScratch("docaf-scaffold-peer-");
    scaffoldPlugin({ root, id: "acme-panel", docafPackageRoot: REPO_ROOT });
    const manifestPath = path.join(root, "plugins", "acme-panel", "package.json");
    const manifest = readJson<Record<string, unknown>>(manifestPath);
    const peers = manifest.peerDependencies as Record<string, string>;
    peers["@angular/core"] = "^20.0.0";
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    const installed = resolveHostPluginVersions(REPO_ROOT).angular as string;
    const message = await expectHostFailure(
      buildDocsPluginHost({
        root,
        allowlist: ["./plugins/acme-panel"],
        snapshotDirectory: path.join(root, ".decaf-docs"),
        catalogPath: path.join(root, ".decaf-docs", "plugins.json"),
        docafPackageRoot: REPO_ROOT,
      }),
      "DOCAF_PLUGIN_PEER_MISMATCH"
    );

    expect(message).toContain("acme-panel");
    expect(message).toContain("@angular/core");
    expect(message).toContain("^20.0.0");
    expect(message).toContain(installed);
  });

  it("rejects an unsupported plugin apiVersion with a manifest diagnostic", async () => {
    const root = makeScratch("docaf-scaffold-api-");
    scaffoldPlugin({ root, id: "acme-panel", docafPackageRoot: REPO_ROOT });
    const manifestPath = path.join(root, "plugins", "acme-panel", "package.json");
    const manifest = readJson<Record<string, unknown>>(manifestPath);
    const decaf = manifest.decaf as Record<string, unknown>;
    const plugin = decaf.plugin as Record<string, unknown>;
    plugin.apiVersion = 1;
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

    expect(() =>
      resolveDocsPluginPackage(root, "./plugins/acme-panel")
    ).toThrow(/apiVersion 1 is not supported/);
    try {
      resolveDocsPluginPackage(root, "./plugins/acme-panel");
    } catch (error) {
      expect(codesOf(error)).toContain("DOCAF_PLUGIN_MANIFEST_INVALID");
    }

    const message = await expectHostFailure(
      buildDocsPluginHost({
        root,
        allowlist: ["./plugins/acme-panel"],
        snapshotDirectory: path.join(root, ".decaf-docs"),
        catalogPath: path.join(root, ".decaf-docs", "plugins.json"),
        docafPackageRoot: REPO_ROOT,
      }),
      "DOCAF_PLUGIN_MANIFEST_INVALID"
    );
    expect(message).toContain("apiVersion");
  });
});

describe("docaf plugin list", () => {
  it("prints only the explicit allowlist, writes no catalog and loads no entry", () => {
    const consumer = makeScratch("docaf-plugin-list-");
    writeFile(
      consumer,
      "package.json",
      JSON.stringify(
        {
          name: "docaf-plugin-list-consumer",
          version: "1.0.0",
          type: "module",
          docaf: { plugins: ["docaf-plugin-allowed"] },
        },
        null,
        2
      )
    );
    const allowedSentinel = path.join(consumer, "allowed-loaded.sentinel");
    const shadowSentinel = path.join(consumer, "shadow-loaded.sentinel");
    writeInstalledPlugin(
      consumer,
      "docaf-plugin-allowed",
      "allowed-plugin",
      allowedSentinel
    );
    writeInstalledPlugin(
      consumer,
      "docaf-plugin-shadow",
      "shadow-plugin",
      shadowSentinel
    );

    const json = runDocsCli(["plugin", "list", "--json"], { cwd: consumer });
    expect(json.status).toBe(0);
    const parsed = JSON.parse(json.stdout) as PluginListOutput;
    expect(parsed.errors).toEqual([]);
    const listedIds = parsed.plugins.map((entry) => entry.id);
    // D6 made the two generator plugins default-on, so the resolved allowlist
    // contains them alongside the one explicitly listed package.
    expect(listedIds).toEqual(
      expect.arrayContaining(["allowed-plugin", ...DEFAULT_PLUGIN_IDS])
    );
    expect(listedIds).not.toContain("shadow-plugin");
    expect(parsed.plugins.map((entry) => entry.packageName)).toEqual(
      expect.arrayContaining(["docaf-plugin-allowed"])
    );
    expect(
      parsed.plugins.find((entry) => entry.id === "allowed-plugin")?.apiVersion
    ).toBe(2);
    expect(json.stdout).not.toContain("shadow-plugin");
    expect(json.stdout).not.toContain("docaf-plugin-shadow");

    const plain = runDocsCli(["plugin", "list"], { cwd: consumer });
    expect(plain.status).toBe(0);
    expect(plain.stdout).toContain("allowed-plugin");
    expect(plain.stdout).not.toContain("shadow-plugin");
    expect(plain.stdout).not.toContain("docaf-plugin-shadow");
    expect(plain.stdout).toContain("listing enables nothing");

    expect(fs.existsSync(allowedSentinel)).toBe(false);
    expect(fs.existsSync(shadowSentinel)).toBe(false);
    expect(listFiles(consumer).filter((file) => file.endsWith("plugins.json"))).toEqual(
      []
    );
  });
});
