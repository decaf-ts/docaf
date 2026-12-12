import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TMP_ROOT = path.join(ROOT, "tmp");

const PLUGIN_ID = "acme-panel";
const PACKAGE_NAME = "docaf-plugin-acme-panel";
// D6 made these generator plugins default-on, so the effective allowlist and
// built catalog contain them alongside the scaffolded package.
const DEFAULT_PLUGIN_IDS = ["docaf-component", "docaf-storybook"];
const PANEL_SELECTOR = ".docaf-acme-panel-panel";
const PAGE_SELECTOR = ".docaf-acme-panel-page";
const PAGE_HEADING = ".docaf-acme-panel-page-heading";
const PAGE_ROUTE = "/#/plugins/acme-panel";
const HOME_ROUTE = "/#/";
const THEME_TARGET = `assets/plugins/${PLUGIN_ID}/assets/${PLUGIN_ID}.css`;
const LOCALE_TARGET = `assets/plugins/${PLUGIN_ID}/assets/${PLUGIN_ID}.en.json`;

const MIME: Record<string, string> = {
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

function playwright(): any {
  const root = process.env.PLAYWRIGHT_ROOT;
  if (root) {
    return createRequire(path.join(root, "package.json"))("playwright");
  }
  return createRequire(path.join(ROOT, "package.json"))("playwright");
}

function makeConsumer(): string {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  const root = fs.mkdtempSync(
    path.join(TMP_ROOT, "docaf-plugin-scaffold-e2e-")
  );
  fs.cpSync(
    path.join(ROOT, "tests", "fixtures", "vertical-slice", "src"),
    path.join(root, "src"),
    { recursive: true }
  );
  fs.writeFileSync(path.join(root, "tsconfig.json"), TSCONFIG, "utf8");
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ name: "docaf-plugin-scaffold-e2e", version: "1.2.3", type: "module" }, null, 2),
    "utf8"
  );
  return root;
}

function runCli(
  root: string,
  args: string[]
): { stdout: string; stderr: string } {
  const result = spawnSync(
    process.execPath,
    [path.join(ROOT, "bin", "docaf.mjs"), ...args],
    { cwd: root, encoding: "utf8", env: { ...process.env } }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `docaf ${args.join(" ")} failed with status ${result.status}\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`
    );
  }
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}

function installSymlink(consumer: string): void {
  const nodeModules = path.join(consumer, "node_modules");
  fs.mkdirSync(nodeModules, { recursive: true });
  const link = path.join(nodeModules, PACKAGE_NAME);
  fs.rmSync(link, { recursive: true, force: true });
  fs.symlinkSync(path.join("..", "plugins", PLUGIN_ID), link);
  const manifest = JSON.parse(
    fs.readFileSync(path.join(link, "package.json"), "utf8")
  );
  assert.equal(manifest.name, PACKAGE_NAME);
}

function staticServer(directory: string) {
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
      const body = await fs.promises.readFile(file);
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

async function listen(server: any): Promise<string> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("plugin scaffold e2e static server did not expose a port");
  }
  return `http://127.0.0.1:${address.port}`;
}

function collector(page: any) {
  const errors: string[] = [];
  page.on("pageerror", (error: Error) => errors.push(String(error)));
  page.on("console", (message: any) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

const JIT_PATTERN =
  /JIT|compiler unavailable|not compiled|is not part of any NgModule|Can't resolve all parameters/i;

function assertNoJitErrors(errors: string[], label: string): void {
  const jit = errors.filter((entry) => JIT_PATTERN.test(entry));
  assert.equal(
    jit.length,
    0,
    `${label} reported JIT/compile errors: ${jit.join(" | ")}`
  );
}

async function assertNoFailedContributions(
  page: any,
  label: string
): Promise<void> {
  const failed = await page.locator(".docs-contribution-failed").count();
  assert.equal(
    failed,
    0,
    `${label} rendered ${failed} .docs-contribution-failed block(s)`
  );
}

async function assertVisible(
  page: any,
  selector: string,
  label: string,
  errors: string[]
): Promise<void> {
  try {
    await page
      .locator(selector)
      .first()
      .waitFor({ state: "visible", timeout: 15000 });
  } catch (error) {
    const fallback = await page
      .locator(".docs-contribution-failed")
      .allInnerTexts()
      .catch(() => [] as string[]);
    throw new Error(
      `${label} did not render (${selector}). Console errors: ${
        errors.length ? errors.join(" | ") : "none"
      }. Panel error fallbacks: ${
        fallback.length ? fallback.join(" | ") : "none"
      }. Underlying: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

async function main(): Promise<void> {
  const consumer = makeConsumer();
  const output = path.join(consumer, "out");
  const server = staticServer(output);
  let browser: any;
  try {
    process.stderr.write("scaffolding plugin through the built CLI\n");
    const scaffold = runCli(consumer, [
      "plugin",
      "create",
      PLUGIN_ID,
      "--allowlist",
    ]);
    assert.match(scaffold.stdout, /created plugin "acme-panel"/);

    const pluginDirectory = path.join(consumer, "plugins", PLUGIN_ID);
    for (const relative of [
      "package.json",
      "index.ts",
      "assets/acme-panel.css",
      "assets/acme-panel.en.json",
      "README.md",
    ]) {
      assert.ok(
        fs.existsSync(path.join(pluginDirectory, relative)),
        `scaffold is missing ${relative}`
      );
    }
    const pluginManifest = JSON.parse(
      fs.readFileSync(path.join(pluginDirectory, "package.json"), "utf8")
    );
    assert.equal(pluginManifest.decaf.plugin.apiVersion, 2);
    assert.equal(pluginManifest.decaf.plugin.id, PLUGIN_ID);

    const projectManifest = JSON.parse(
      fs.readFileSync(path.join(consumer, "package.json"), "utf8")
    );
    assert.deepEqual(projectManifest.docaf.plugins, [PACKAGE_NAME]);

    installSymlink(consumer);

    const list = runCli(consumer, ["plugin", "list", "--json"]);
    const listed = JSON.parse(list.stdout);
    const listedIds = listed.plugins.map((entry: { id: string }) => entry.id);
    assert.deepEqual(
      [...listedIds].sort(),
      [PLUGIN_ID, ...DEFAULT_PLUGIN_IDS].sort()
    );
    const scaffolded = listed.plugins.find(
      (entry: { id: string }) => entry.id === PLUGIN_ID
    );
    assert.ok(scaffolded, "scaffolded plugin is missing from plugin list");
    assert.equal(scaffolded.apiVersion, 2);
    assert.equal(
      fs.existsSync(path.join(consumer, ".decaf-docs", "plugins.json")),
      false,
      "plugin list must not write a plugin catalog"
    );

    process.stderr.write("building scaffolded plugin docs app\n");
    runCli(consumer, [
      "build",
      "--tsconfig",
      "./tsconfig.json",
      "--include",
      "src/**/*.ts",
      "--renderer",
      "angular",
      "--output",
      "./out",
      "--base-href",
      "./",
      "--configuration",
      "production",
      "--snapshot-dir",
      "./.decaf-docs",
    ]);

    const html = fs.readFileSync(path.join(output, "index.html"), "utf8");
    assert.doesNotMatch(html, /type\s*=\s*["']module["']/i);
    for (const script of [
      'src="main.js"',
      'src="assets/docs/navigation.js"',
      'src="assets/docs/pages.js"',
      'src="assets/docs/search.js"',
      'src="assets/i18n/en.js"',
      'src="file-protocol-shim.js"',
    ]) {
      assert.ok(html.includes(script), `index.html is missing ${script}`);
    }
    assert.ok(
      !html.includes('src="assets/docs/snapshot.js"'),
      "index.html still references assets/docs/snapshot.js"
    );
    assert.ok(
      html.includes(`<link rel="stylesheet" href="${THEME_TARGET}">`),
      "index.html is missing the scaffolded plugin theme stylesheet link"
    );

    for (const asset of [THEME_TARGET, LOCALE_TARGET]) {
      assert.ok(
        fs.existsSync(path.join(output, asset)),
        `built site is missing ${asset}`
      );
    }
    const catalogPath = path.join(output, "assets", "plugins", "plugins.json");
    assert.ok(fs.existsSync(catalogPath), "built site is missing plugins.json");
    const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
    assert.deepEqual(
      [...catalog.plugins.map((entry: { id: string }) => entry.id)].sort(),
      [PLUGIN_ID, ...DEFAULT_PLUGIN_IDS].sort()
    );
    const scaffoldedEntry = catalog.plugins.find(
      (entry: { id: string }) => entry.id === PLUGIN_ID
    );
    assert.ok(scaffoldedEntry, "built catalog is missing the scaffolded plugin");
    assert.deepEqual(
      scaffoldedEntry.contributions.map(
        (entry: { kind: string; id: string }) => `${entry.kind}:${entry.id}`
      ),
      [
        "panel:acme-panel.panel",
        "page:acme-panel.page",
        "theme:acme-panel.theme",
        "locale:acme-panel.locale",
        "generator:acme-panel.generator",
      ]
    );

    const main = fs.readFileSync(path.join(output, "main.js"), "utf8");
    for (const marker of [
      "AcmePanelPanelComponent",
      "AcmePanelPageComponent",
      "docaf-acme-panel-panel",
      "docaf-acme-panel-page",
      "plugins/acme-panel",
    ]) {
      assert.ok(main.includes(marker), `main.js is missing ${marker}`);
    }

    const i18n = fs.readFileSync(
      path.join(output, "assets", "i18n", "en.js"),
      "utf8"
    );
    assert.ok(
      i18n.includes("ACME_PANEL_TITLE") && i18n.includes("Acme Panel"),
      "locale namespace was not merged into assets/i18n/en.js"
    );

    const baseUrl = await listen(server);
    const { chromium } = playwright();
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });

    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = collector(page);

    await page.goto(`${baseUrl}${HOME_ROUTE}`, { waitUntil: "networkidle" });
    await assertVisible(page, PANEL_SELECTOR, "served scaffolded plugin panel", errors);
    await assertNoFailedContributions(page, "served scaffolded plugin panel");

    await page.goto(`${baseUrl}${PAGE_ROUTE}`, { waitUntil: "networkidle" });
    await assertVisible(page, PAGE_SELECTOR, "served scaffolded plugin page", errors);
    assert.match(page.url(), /#\/plugins\/acme-panel$/);
    const heading = await page.locator(PAGE_HEADING).first().innerText();
    assert.match(heading, /Acme Panel page/);
    await assertNoFailedContributions(page, "served scaffolded plugin page");
    assertNoJitErrors(errors, "served scaffolded plugin site");
    await context.close();

    const fileContext = await browser.newContext();
    const filePage = await fileContext.newPage();
    const fileErrors = collector(filePage);
    const fileIndex = pathToFileURL(path.join(output, "index.html")).href;
    await filePage.goto(`${fileIndex}#/`, { waitUntil: "load" });
    await assertVisible(
      filePage,
      PANEL_SELECTOR,
      "file:// scaffolded plugin panel",
      fileErrors
    );
    await assertNoFailedContributions(filePage, "file:// scaffolded plugin panel");
    await filePage.goto(`${fileIndex}#/plugins/acme-panel`, {
      waitUntil: "load",
    });
    await assertVisible(
      filePage,
      PAGE_SELECTOR,
      "file:// scaffolded plugin page",
      fileErrors
    );
    await assertNoFailedContributions(filePage, "file:// scaffolded plugin page");
    assertNoJitErrors(fileErrors, "file:// scaffolded plugin site");
    await fileContext.close();

    process.stdout.write(
      JSON.stringify({
        ok: true,
        consumer,
        pluginDirectory,
        served: { home: HOME_ROUTE, page: PAGE_ROUTE },
        file: {
          index: fileIndex,
          page: `${fileIndex}#/plugins/acme-panel`,
        },
        contributions: scaffoldedEntry.contributions.length,
        output,
      }) + "\n"
    );
  } finally {
    if (browser) await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(consumer, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(
    `docs-plugin-scaffold e2e failed: ${
      error instanceof Error ? error.stack ?? error.message : String(error)
    }\n`
  );
  process.exitCode = 1;
});
