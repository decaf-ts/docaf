import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PLUGIN_DIR = path.join(
  ROOT,
  "tests",
  "fixtures",
  "plugins",
  "angular-panel-plugin"
);
const PLUGIN_ID = "angular-panel-fixture";
const PANEL_SELECTOR = ".docs-angular-fixture-panel";
const PAGE_SELECTOR = ".docs-angular-fixture-page";
const PAGE_ROUTE = "/#/fixture/angular";
const HOME_ROUTE = "/#/";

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

function makeProject(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "docaf-plugin-e2e-"));
  fs.cpSync(path.join(ROOT, "tests", "fixtures", "vertical-slice", "src"), path.join(root, "src"), {
    recursive: true,
  });
  fs.writeFileSync(
    path.join(root, "tsconfig.json"),
    TSCONFIG,
    "utf8"
  );
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ name: "docaf-plugin-e2e", version: "1.2.3" }),
    "utf8"
  );
  return root;
}

function runCli(root: string, args: string[]): void {
  const result = spawnSync(
    process.execPath,
    [path.join(ROOT, "bin", "docaf.mjs"), "build", ...args],
    { cwd: root, encoding: "utf8", env: { ...process.env } }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      `docaf build failed with status ${result.status}\n--- stdout ---\n${
        result.stdout
      }\n--- stderr ---\n${result.stderr}`
    );
  }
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
    throw new Error("plugin e2e static server did not expose a port");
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
  assert.equal(failed, 0, `${label} rendered ${failed} .docs-contribution-failed block(s)`);
}

async function assertVisible(
  page: any,
  selector: string,
  label: string,
  errors: string[]
): Promise<void> {
  try {
    await page.locator(selector).first().waitFor({ state: "visible", timeout: 15000 });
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
  const project = makeProject();
  const output = path.join(project, "out");
  const server = staticServer(output);
  let browser: any;
  try {
    process.stderr.write("building plugin docs app\n");
    runCli(project, [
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
      "./snap",
      "--plugin",
      PLUGIN_DIR,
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
      fs.existsSync(
        path.join(
          output,
          "assets",
          "plugins",
          PLUGIN_ID,
          "assets",
          "angular-panel.css"
        )
      ),
      "built site is missing the copied plugin stylesheet"
    );

    const baseUrl = await listen(server);
    const { chromium } = playwright();
    browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
    const context = await browser.newContext();
    const page = await context.newPage();
    const errors = collector(page);

    await page.goto(`${baseUrl}${PAGE_ROUTE}`, { waitUntil: "networkidle" });
    await assertVisible(page, PAGE_SELECTOR, "served plugin page", errors);
    await assertNoFailedContributions(page, "served plugin page");
    assert.match(page.url(), /#\/fixture\/angular$/);

    await page.goto(`${baseUrl}${HOME_ROUTE}`, { waitUntil: "networkidle" });
    await assertVisible(page, PANEL_SELECTOR, "served plugin panel", errors);
    await assertNoFailedContributions(page, "served plugin panel");
    assertNoJitErrors(errors, "served plugin site");
    await context.close();

    const fileContext = await browser.newContext();
    const filePage = await fileContext.newPage();
    const fileErrors = collector(filePage);
    const fileIndex = pathToFileURL(path.join(output, "index.html")).href;
    await filePage.goto(`${fileIndex}#/fixture/angular`, { waitUntil: "load" });
    await assertVisible(
      filePage,
      PAGE_SELECTOR,
      "file:// plugin page",
      fileErrors
    );
    await assertNoFailedContributions(filePage, "file:// plugin page");
    await filePage.goto(`${fileIndex}#/`, { waitUntil: "load" });
    await assertVisible(
      filePage,
      PANEL_SELECTOR,
      "file:// plugin panel",
      fileErrors
    );
    await assertNoFailedContributions(filePage, "file:// plugin panel");
    assertNoJitErrors(fileErrors, "file:// plugin site");
    await fileContext.close();

    process.stdout.write(
      JSON.stringify({
        ok: true,
        served: { home: HOME_ROUTE, page: PAGE_ROUTE },
        file: {
          index: fileIndex,
          page: `${fileIndex}#/fixture/angular`,
        },
        output,
      }) + "\n"
    );
  } finally {
    if (browser) await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(project, { recursive: true, force: true });
  }
}

main().catch((error) => {
  process.stderr.write(
    `docs-plugin-bundling e2e failed: ${
      error instanceof Error ? error.stack ?? error.message : String(error)
    }\n`
  );
  process.exitCode = 1;
});
