import fs from "node:fs";
import path from "node:path";
import {
  REPO_ROOT,
  cleanupTempDirs,
  copyFixture,
  makeTempDir,
  readJson,
  runDocsCli,
  writeFile,
} from "../support/harness";

const PLUGIN_DIR = path.join(
  REPO_ROOT,
  "tests",
  "fixtures",
  "plugins",
  "angular-panel-plugin"
);
const PLUGIN_ID = "angular-panel-fixture";
const DEFAULT_PLUGIN_IDS = ["docaf-component", "docaf-storybook"];
const DISABLE_DEFAULT_PLUGINS = [
  "!@decaf-ts/docaf-plugin-component",
  "!@decaf-ts/docaf-plugin-storybook",
];
const PANEL_MARKER = "docs-angular-fixture-panel";
const PAGE_MARKER = "docs-angular-fixture-page";
const PAGE_ROUTE = "fixture/angular";
const THEME_TARGET = `assets/plugins/${PLUGIN_ID}/assets/angular-panel.css`;
const LOCALE_TARGET = `assets/plugins/${PLUGIN_ID}/assets/angular-panel.en.json`;
const BUDGET_WARNING_BYTES = 3 * 1024 * 1024;
// The file:// classic rebundle inlines all lazy Angular chunks into main.js.
// With the for-angular 1.7.2 + Ionic 9 baseline the raw production initial
// bundle is ~80 KB over 240 files, while the classic rebundle measures ~9.28 MB
// (zero-plugin 9,278,859 bytes, fixture-plugin 9,283,080 bytes), so 12 MiB
// keeps headroom while still catching meaningful bundle growth.
const BUDGET_ERROR_BYTES = 12 * 1024 * 1024;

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

interface BuildOptions {
  output: string;
  snapshot: string;
  plugin?: string;
  disableDefaults?: boolean;
}

interface CliBuild {
  stdout: string;
  stderr: string;
}

interface FileSizes {
  mainJs: number;
  stylesheets: number;
  initial: number;
  assets: number;
  published: number;
}

function makeDocsProject(prefix: string): string {
  const root = makeTempDir(prefix);
  copyFixture("vertical-slice/src", path.join(root, "src"));
  writeFile(root, "tsconfig.json", TSCONFIG);
  writeFile(
    root,
    "package.json",
    JSON.stringify({ name: "docaf-plugin-fixture", version: "1.2.3" })
  );
  return root;
}

function buildArgs(options: BuildOptions): string[] {
  return [
    "build",
    "--tsconfig",
    "./tsconfig.json",
    "--include",
    "src/**/*.ts",
    "--renderer",
    "angular",
    "--output",
    options.output,
    "--base-href",
    "./",
    "--configuration",
    "production",
    "--snapshot-dir",
    options.snapshot,
    ...(options.plugin ? ["--plugin", options.plugin] : []),
    ...(options.disableDefaults
      ? DISABLE_DEFAULT_PLUGINS.flatMap((entry) => ["--plugin", entry])
      : []),
  ];
}

function build(root: string, options: BuildOptions): CliBuild {
  const result = runDocsCli(buildArgs(options), { cwd: root });
  if (result.status !== 0) {
    throw new Error(
      `docaf build failed with status ${result.status}\n--- stdout ---\n${
        result.stdout
      }\n--- stderr ---\n${result.stderr}`
    );
  }
  return { stdout: result.stdout, stderr: result.stderr };
}

function readText(file: string): string {
  return fs.readFileSync(file, "utf8");
}

function fileSize(file: string): number {
  return fs.statSync(file).size;
}

function walkFiles(directory: string, prefix = ""): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(absolute, relative));
    else files.push(relative);
  }
  return files;
}

function sumBytes(directory: string, files: readonly string[]): number {
  return files.reduce(
    (total, relative) => total + fileSize(path.join(directory, relative)),
    0
  );
}

function publishedSizes(output: string): FileSizes {
  const entries = fs
    .readdirSync(output, { withFileTypes: true })
    .filter((entry) => entry.name !== ".docaf-angular-app");
  const files = entries.flatMap((entry) =>
    entry.isDirectory()
      ? walkFiles(path.join(output, entry.name), entry.name)
      : [entry.name]
  );
  const mainJs = fileSize(path.join(output, "main.js"));
  const stylesheets = files
    .filter((file) => /^styles-.*\.css$/.test(file))
    .reduce((total, file) => total + fileSize(path.join(output, file)), 0);
  const assets = files
    .filter((file) => file.startsWith("assets/"))
    .reduce((total, file) => total + fileSize(path.join(output, file)), 0);
  return {
    mainJs,
    stylesheets,
    initial: mainJs + stylesheets,
    assets,
    published: sumBytes(output, files),
  };
}

function readDataScript(file: string): unknown {
  const source = readText(file);
  const match = source.match(/JSON\.parse\(("(?:[^"\\]|\\.)*")\)/);
  if (!match) {
    throw new Error(`Data script ${file} does not contain a JSON.parse payload`);
  }
  return JSON.parse(JSON.parse(match[1]) as string);
}

function pluginCatalog(snapshotDirectory: string): {
  digest: string;
  plugins: { id: string; contributions: { kind: string; id: string }[] }[];
} {
  return readJson(path.join(snapshotDirectory, "plugins.json"));
}

function buildCache(snapshotDirectory: string): {
  fingerprint: string;
  counts: Record<string, number>;
} {
  return readJson(path.join(snapshotDirectory, "build-cache.json"));
}

function expectHexDigest(value: string): void {
  expect(value).toMatch(/^[a-f0-9]{64}$/);
}

function expectHexFingerprint(value: string): void {
  expect(value).toMatch(/^[a-f0-9]{16}$/);
}

afterAll(() => cleanupTempDirs());

describe("docaf build-time plugin bundling", () => {
  let project: string;
  let primaryOutput: string;
  let primarySnapshot: string;

  beforeAll(() => {
    project = makeDocsProject("docaf-plugin-primary-");
    primaryOutput = path.join(project, "out-plugin");
    primarySnapshot = path.join(project, "snap-plugin");
    build(project, {
      output: "./out-plugin",
      snapshot: "./snap-plugin",
      plugin: PLUGIN_DIR,
    });
  }, 600000);

  it("bundles the allowlisted plugin panel, page route, theme, locale and assets", () => {
    const html = readText(path.join(primaryOutput, "index.html"));
    expect(html).not.toMatch(/type\s*=\s*["']module["']/i);
    const scripts = [
      'src="assets/docs/navigation.js"',
      'src="assets/docs/pages.js"',
      'src="assets/docs/search.js"',
      'src="assets/i18n/en.js"',
      'src="file-protocol-shim.js"',
      'src="main.js"',
    ];
    for (const script of scripts) expect(html).toContain(script);
    const offsets = scripts.map((script) => html.indexOf(script));
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(html).not.toContain('src="assets/docs/snapshot.js"');
    expect(
      fs.existsSync(path.join(primaryOutput, "assets", "docs", "snapshot.js"))
    ).toBe(true);
    expect(html).toContain(
      `<link rel="stylesheet" href="${THEME_TARGET}">`
    );

    const main = readText(path.join(primaryOutput, "main.js"));
    expect(main).toContain(PANEL_MARKER);
    expect(main).toContain(PAGE_MARKER);
    expect(main).toContain(PAGE_ROUTE);

    const i18n = readDataScript(
      path.join(primaryOutput, "assets", "i18n", "en.js")
    ) as { en: Record<string, Record<string, string>> };
    expect(i18n.en[PLUGIN_ID]).toMatchObject({
      API_FIXTURE_TITLE: "Angular panel fixture",
      API_FIXTURE_PAGE_HEADING: "Angular fixture page",
    });

    expect(fs.existsSync(path.join(primaryOutput, THEME_TARGET))).toBe(true);
    expect(fs.existsSync(path.join(primaryOutput, LOCALE_TARGET))).toBe(true);
    expect(fs.existsSync(path.join(primarySnapshot, "plugins.json"))).toBe(
      true
    );

    const catalog = pluginCatalog(primarySnapshot);
    expectHexDigest(catalog.digest);
    expect(catalog.plugins.map((entry) => entry.id)).toEqual(
      [PLUGIN_ID, ...DEFAULT_PLUGIN_IDS].sort()
    );
    const fixturePlugin = catalog.plugins.find(
      (entry) => entry.id === PLUGIN_ID
    );
    expect(fixturePlugin).toBeDefined();
    expect(
      fixturePlugin!.contributions.map(
        (contribution) => `${contribution.kind}:${contribution.id}`
      )
    ).toEqual([
      "panel:angular-panel-fixture.panel",
      "page:angular-panel-fixture.page",
      "theme:angular-panel-fixture.theme",
      "locale:angular-panel-fixture.locale",
    ]);

    const cache = buildCache(primarySnapshot);
    expectHexFingerprint(cache.fingerprint);
    expect(cache.counts.doclets).toBeGreaterThan(0);

    const outputCatalog = readJson<{
      digest: string;
      contributions: { panels: unknown[]; pages: unknown[] };
    }>(path.join(primaryOutput, "assets", "plugins", "plugins.json"));
    expect(outputCatalog.digest).toBe(catalog.digest);
    expect(outputCatalog.contributions.panels).toHaveLength(1);
    expect(outputCatalog.contributions.pages).toHaveLength(1);
  });

  it(
    "produces byte-identical output across two clean builds with identical inputs",
    () => {
      build(project, {
        output: "./out-det-a",
        snapshot: "./snap-det-a",
        plugin: PLUGIN_DIR,
      });
      build(project, {
        output: "./out-det-b",
        snapshot: "./snap-det-b",
        plugin: PLUGIN_DIR,
      });
      const first = path.join(project, "out-det-a");
      const second = path.join(project, "out-det-b");
      const compared = [
        "index.html",
        "main.js",
        "file-protocol-shim.js",
        "assets/i18n/en.js",
        // Page-index payloads replaced the full snapshot on static pages;
        // snapshot.js is still emitted but no longer referenced by pages.
        "assets/docs/navigation.js",
        "assets/docs/pages.js",
        "assets/docs/search.js",
        "assets/plugins/plugins.json",
        THEME_TARGET,
        LOCALE_TARGET,
      ];
      for (const file of compared) {
        const left = fs.readFileSync(path.join(first, file));
        const right = fs.readFileSync(path.join(second, file));
        expect(right.equals(left)).toBe(true);
      }
    },
    900000
  );

  it(
    "removes every plugin artifact on rebuild when it is dropped from the allowlist",
    () => {
      const output = "./out-remove";
      const snapshot = "./snap-remove";
      build(project, { output, snapshot, plugin: PLUGIN_DIR });
      const outputDirectory = path.join(project, output);
      expect(
        fs.existsSync(path.join(outputDirectory, "assets", "plugins"))
      ).toBe(true);
      expect(readText(path.join(outputDirectory, "main.js"))).toContain(
        PANEL_MARKER
      );

      build(project, { output, snapshot, disableDefaults: true });
      const html = readText(path.join(outputDirectory, "index.html"));
      const main = readText(path.join(outputDirectory, "main.js"));
      expect(
        fs.existsSync(path.join(outputDirectory, "assets", "plugins"))
      ).toBe(false);
      expect(fs.existsSync(path.join(outputDirectory, THEME_TARGET))).toBe(
        false
      );
      expect(html).not.toContain("assets/plugins");
      expect(html).not.toContain(PLUGIN_ID);
      expect(main).not.toContain(PANEL_MARKER);
      expect(main).not.toContain(PAGE_MARKER);
      expect(main).not.toContain(PAGE_ROUTE);
    },
    900000
  );

  it(
    "changes the catalog digest and build fingerprint and misses the cache when the plugin entry changes",
    () => {
      const scratchRoot = path.join(REPO_ROOT, "tmp");
      fs.mkdirSync(scratchRoot, { recursive: true });
      const temporaryRoot = fs.mkdtempSync(
        path.join(scratchRoot, "docaf-plugin-fingerprint-")
      );
      const pluginCopy = path.join(temporaryRoot, "angular-panel-plugin");
      fs.cpSync(PLUGIN_DIR, pluginCopy, { recursive: true });
      try {
        const output = "./out-fingerprint";
        const snapshot = "./snap-fingerprint";
        build(project, { output, snapshot, plugin: pluginCopy });
        const before = {
          catalog: pluginCatalog(path.join(project, snapshot)),
          cache: buildCache(path.join(project, snapshot)),
          main: readText(path.join(project, output, "main.js")),
        };
        expectHexDigest(before.catalog.digest);
        expectHexFingerprint(before.cache.fingerprint);

        const entry = path.join(pluginCopy, "index.ts");
        const source = readText(entry);
        const changed = source.replace(
          "Angular fixture panel",
          "Angular fixture panel updated"
        );
        expect(changed).not.toBe(source);
        fs.writeFileSync(entry, changed, "utf8");

        const rebuild = build(project, { output, snapshot, plugin: pluginCopy });
        const after = {
          catalog: pluginCatalog(path.join(project, snapshot)),
          cache: buildCache(path.join(project, snapshot)),
          main: readText(path.join(project, output, "main.js")),
        };

        console.log(
          `[D4 fingerprint] ${JSON.stringify({
            before: {
              digest: before.catalog.digest,
              fingerprint: before.cache.fingerprint,
            },
            after: {
              digest: after.catalog.digest,
              fingerprint: after.cache.fingerprint,
            },
            cacheMissed: rebuild.stdout.includes("docs snapshot written"),
          })}`
        );

        expect(after.catalog.digest).not.toBe(before.catalog.digest);
        expect(after.cache.fingerprint).not.toBe(before.cache.fingerprint);
        expect(rebuild.stdout).toContain("docs snapshot written");
        expect(rebuild.stdout).not.toContain("reused from cache");
        expect(rebuild.stdout).toContain(after.catalog.digest);
        expect(after.main).toContain("Angular fixture panel updated");
        expect(after.main).not.toBe(before.main);
      } finally {
        fs.rmSync(temporaryRoot, { recursive: true, force: true });
      }
    },
    900000
  );

  it(
    "records main.js and asset sizes for zero-plugin and fixture-plugin builds within the Angular budget",
    () => {
      const zeroOutput = "./out-zero";
      build(project, {
        output: zeroOutput,
        snapshot: "./snap-zero",
        disableDefaults: true,
      });
      const fixture = publishedSizes(primaryOutput);
      const zero = publishedSizes(path.join(project, zeroOutput));

      console.log(
        `[D4 bundle] ${JSON.stringify({
          fixture,
          zero,
          budgetWarningBytes: BUDGET_WARNING_BYTES,
          budgetErrorBytes: BUDGET_ERROR_BYTES,
        })}`
      );

      expect(fixture.mainJs).toBeGreaterThanOrEqual(zero.mainJs);
      expect(fixture.assets).toBeGreaterThan(zero.assets);
      expect(fixture.mainJs).toBeLessThanOrEqual(BUDGET_ERROR_BYTES);
      expect(zero.mainJs).toBeLessThanOrEqual(BUDGET_ERROR_BYTES);
      expect(fixture.initial).toBeLessThanOrEqual(BUDGET_ERROR_BYTES);
      expect(zero.initial).toBeLessThanOrEqual(BUDGET_ERROR_BYTES);
      expect(fixture.assets).toBeLessThanOrEqual(BUDGET_ERROR_BYTES);
      for (const report of [fixture, zero]) {
        if (report.initial > BUDGET_WARNING_BYTES) {
          console.warn(
            `[D4 bundle] initial bundle ${report.initial} bytes exceeds the 3mb warning budget`
          );
        }
      }
    },
    900000
  );
});
