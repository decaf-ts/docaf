#!/usr/bin/env node
/**
 * Generates the docaf D0 zero-plugin baseline.
 *
 * Provenance:
 *  - Source fixture: tests/fixtures/vertical-slice/src (the reproducible
 *    zero-plugin input the e2e suite already uses).
 *  - Snapshot identity is fixed (`d0-zero-plugin` / `d0-baseline`) so the
 *    canonical snapshot, its content hash, and every rendered DOM capture are
 *    byte-reproducible.
 *  - The slot vocabulary the baseline is paired with is
 *    tests/fixtures/docs-baseline/docs-plugin-v1.json.
 *
 * Outputs (all workspace-relative):
 *  - tests/fixtures/docs-baseline/snapshot.json
 *  - tests/fixtures/docs-baseline/dom/served-class.html
 *  - tests/fixtures/docs-baseline/dom/file-class.html
 *  - tests/fixtures/docs-baseline/baseline.json
 *
 * Usage:
 *   node scripts/baseline/generate.mjs          # regenerate in place
 *   node scripts/baseline/generate.mjs --check  # compare against committed
 *
 * Run `npm run build` first so the lib/esm entrypoints are current.
 */
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { normalizeDocsRoot } from "./normalize-dom.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "../..");
const requireFromRoot = createRequire(path.join(ROOT, "package.json"));

const BASELINE_DIR = path.join(ROOT, "tests/fixtures/docs-baseline");
const SNAPSHOT_PATH = path.join(BASELINE_DIR, "snapshot.json");
const DOM_DIR = path.join(BASELINE_DIR, "dom");
const METADATA_PATH = path.join(BASELINE_DIR, "baseline.json");
const VOCABULARY_PATH = path.join(BASELINE_DIR, "docs-plugin-v1.json");

const SOURCE_FIXTURE = "tests/fixtures/vertical-slice/src";
const PROJECT = { name: "@fixture/vertical-slice", version: "1.0.0" };
const SNAPSHOT_ID = "d0-zero-plugin";
const SOURCE_REVISION = "d0-baseline";
const CLASS_ROUTE = "/#/docs/classes/RamAdapter";
const FILE_ROUTE_HASH = CLASS_ROUTE.replace(/^\//, "");
const DOCS_PLUGIN_VERSION = "docs-plugin-v1";
const CONTRACT_VERSIONS = {
  "@decaf-ts/ui-decorators": "1.4.0",
  "@decaf-ts/for-angular": "1.2.1",
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

const checkMode = process.argv.includes("--check");

function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

const emitted = [];
const mismatches = [];
async function emit(absolutePath, content) {
  const relative = path.relative(ROOT, absolutePath).split(path.sep).join("/");
  emitted.push(relative);
  if (!checkMode) {
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, content, "utf8");
    return;
  }
  let existing = null;
  try {
    existing = await fs.readFile(absolutePath, "utf8");
  } catch {
    existing = null;
  }
  if (existing !== content) mismatches.push(relative);
}

async function loadModules() {
  const databaseModule = await import(
    path.join(ROOT, "lib/esm/database/index.js")
  );
  const compilerModule = await import(
    path.join(ROOT, "lib/esm/generator/compiler/DocumentationCompiler.js")
  );
  const buildModule = await import(path.join(ROOT, "lib/esm/build/index.js"));
  const snapshotModule = await import(
    path.join(ROOT, "lib/esm/snapshot/index.js")
  );
  return {
    DocsDatabase: databaseModule.DocsDatabase,
    DocumentationCompiler: compilerModule.DocumentationCompiler,
    AngularDocsBuildTarget: buildModule.AngularDocsBuildTarget,
    stableHash: snapshotModule.stableHash,
    stableStringify: snapshotModule.stableStringify,
  };
}

async function buildSnapshot(mods) {
  const database = new mods.DocsDatabase();
  const compiler = new mods.DocumentationCompiler({
    project: PROJECT,
    rootNames: [path.join(ROOT, SOURCE_FIXTURE)],
    database,
    snapshot: { id: SNAPSHOT_ID, sourceRevision: SOURCE_REVISION },
  });
  const result = await compiler.build(database);
  const snapshot = result.snapshot;
  const canonical = `${JSON.stringify(
    JSON.parse(mods.stableStringify(snapshot)),
    null,
    2
  )}\n`;
  await emit(SNAPSHOT_PATH, canonical);
  return {
    snapshot,
    database,
    extraction: result.extraction,
    canonical,
    contentHash: mods.stableHash(mods.stableStringify(snapshot.tables)),
    snapshotHash: mods.stableHash(mods.stableStringify(snapshot)),
    sha256: sha256(canonical),
  };
}

function staticServer(directory) {
  return createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const requested = decodeURIComponent(url.pathname);
    const relative = requested === "/" ? "index.html" : requested.slice(1);
    const file = path.join(directory, relative);
    if (!file.startsWith(directory)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const body = await fs.readFile(file);
      response.writeHead(200, {
        "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
        "cache-control": "no-store",
      });
      response.end(body);
    } catch {
      response.writeHead(404).end("not found");
    }
  });
}

async function buildApp(mods, built, name, baseHref) {
  const output = path.join(ROOT, "tmp/baseline", name);
  await fs.rm(output, { recursive: true, force: true });
  const target = new mods.AngularDocsBuildTarget({
    packageRoot: ROOT,
    configuration: "development",
  });
  const context = {
    projectRoot: path.join(ROOT, SOURCE_FIXTURE),
    snapshotPath: SNAPSHOT_PATH,
    outputDirectory: output,
    config: {
      project: { name: PROJECT.name, version: PROJECT.version },
      output: { baseHref },
    },
    components: built.extraction.components,
    previews: [],
    layouts: await built.database.layouts.select().execute(),
  };
  await target.validate(context);
  await target.prepare(context);
  await target.build(context);
  return output;
}

async function capture(mods, page, url) {
  await page.goto(url, { waitUntil: "networkidle", timeout: 120000 });
  await page.waitForFunction(
    () =>
      document
        .querySelector("docs-root")
        ?.textContent?.includes("RamAdapter") ?? false,
    null,
    { timeout: 120000 }
  );
  const html = await page.evaluate(
    () => document.querySelector("docs-root")?.outerHTML ?? ""
  );
  return normalizeDocsRoot(html);
}

async function captureBaselines(mods, built) {
  const { chromium } = requireFromRoot("playwright");
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  try {
    const servedOutput = await buildApp(mods, built, "served", "/");
    const server = staticServer(servedOutput);
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
    let servedDom;
    try {
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("baseline static server did not expose a port");
      const page = await context.newPage();
      servedDom = await capture(
        mods,
        page,
        `http://127.0.0.1:${address.port}${CLASS_ROUTE}`
      );
      await page.close();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    await emit(path.join(DOM_DIR, "served-class.html"), servedDom);

    const fileOutput = await buildApp(mods, built, "file", "./");
    const page = await context.newPage();
    const fileUrl = pathToFileURL(path.join(fileOutput, "index.html"));
    fileUrl.hash = FILE_ROUTE_HASH;
    const fileDom = await capture(mods, page, fileUrl.href);
    await page.close();
    await emit(path.join(DOM_DIR, "file-class.html"), fileDom);

    return {
      served: { path: "tests/fixtures/docs-baseline/dom/served-class.html", sha256: sha256(servedDom) },
      file: { path: "tests/fixtures/docs-baseline/dom/file-class.html", sha256: sha256(fileDom) },
    };
  } finally {
    await context.close();
    await browser.close();
  }
}

function metadata(built, dom) {
  return {
    schemaVersion: 1,
    docsPluginVersion: DOCS_PLUGIN_VERSION,
    docsPluginVocabulary: "tests/fixtures/docs-baseline/docs-plugin-v1.json",
    generator: "scripts/baseline/generate.mjs",
    normalizedBy: "scripts/baseline/normalize-dom.mjs",
    contractVersions: CONTRACT_VERSIONS,
    source: {
      fixture: SOURCE_FIXTURE,
      project: PROJECT,
      snapshotBuild: { id: SNAPSHOT_ID, sourceRevision: SOURCE_REVISION },
    },
    snapshot: {
      path: "tests/fixtures/docs-baseline/snapshot.json",
      buildId: built.snapshot.build.id,
      sourceRevision: built.snapshot.build.sourceRevision,
      contentHash: built.contentHash,
      snapshotHash: built.snapshotHash,
      sha256: built.sha256,
    },
    routes: { class: CLASS_ROUTE },
    dom,
    regeneration:
      "npm run build && node scripts/baseline/generate.mjs (compare with --check)",
  };
}

function readVocabularyId() {
  return DOCS_PLUGIN_VERSION;
}

async function assertVocabulary() {
  const raw = await fs.readFile(VOCABULARY_PATH, "utf8");
  const vocabulary = JSON.parse(raw);
  if (vocabulary.id !== readVocabularyId())
    throw new Error(
      `vocabulary id ${vocabulary.id} does not match ${DOCS_PLUGIN_VERSION}`
    );
  return vocabulary;
}

async function main() {
  await assertVocabulary();
  const mods = await loadModules();
  const built = await buildSnapshot(mods);
  const dom = await captureBaselines(mods, built);
  const document = metadata(built, dom);
  const canonicalMetadata = `${JSON.stringify(document, null, 2)}\n`;
  await emit(METADATA_PATH, canonicalMetadata);

  if (checkMode) {
    if (mismatches.length) {
      process.stderr.write(
        `baseline check: ${mismatches.length} artifact(s) differ:\n` +
          mismatches.map((entry) => `  - ${entry}`).join("\n") +
          "\n"
      );
      process.exitCode = 1;
      return;
    }
    process.stdout.write(
      `baseline check: OK (${emitted.length} artifacts match)\n`
    );
  } else {
    process.stdout.write(
      `baseline written: snapshot build ${built.snapshot.build.id} ` +
        `contentHash ${built.contentHash} ` +
        `(${emitted.length} artifacts)\n`
    );
  }
}

main().catch((error) => {
  process.stderr.write(`baseline generate failed: ${error?.stack ?? error}\n`);
  process.exit(1);
});
