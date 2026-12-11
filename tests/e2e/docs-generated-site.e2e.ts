import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const DOCS = path.join(ROOT, "docs");
const ARTIFACTS = path.join(ROOT, "tmp/e2e-artifacts");
const DESKTOP = { width: 1440, height: 1000 };
const MOBILE = { width: 390, height: 844 };
const HOME = "/";
const CLASS_ROUTE = "/docs/classes/DocsPageService";
const COMPONENT_ROUTE = "/docs/components/DocsBodyLayoutComponent";
const MERMAID_ROUTE = "/docs/classes/DocsPageService";
const TUTORIAL_ROUTE = "/tutorials/For%20Developers";
const NOT_FOUND_ROUTE = "/docs/classes/DoesNotExist";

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

type Evidence = Record<string, unknown>;
type Result = {
  name: string;
  ok: boolean;
  evidence?: Evidence;
  error?: string;
};

function playwright(): any {
  const root = process.env.PLAYWRIGHT_ROOT;
  if (root) {
    const requireFrom = createRequire(path.join(root, "package.json"));
    return requireFrom("playwright");
  }
  return createRequire(import.meta.url)("playwright");
}

function axeModule(): any {
  return createRequire(import.meta.url)("@axe-core/playwright");
}

function axeFailure(violations: any[]): string {
  return violations
    .map(
      (violation) =>
        `${violation.id} (${violation.impact}): ${violation.nodes
          .map((node: any) => node.target.join(" "))
          .join(", ")}`
    )
    .join("; ");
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
      const body = await fs.readFile(file);
      response.writeHead(200, {
        "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
        "cache-control": "no-store",
        // Storybook runs in an opaque-origin sandbox, so its module/resource
        // loads are cross-origin. GitHub Pages sends this header for every
        // asset; mirror it locally so the sandboxed previews load here too.
        "access-control-allow-origin": "*",
      });
      response.end(body);
    } catch {
      response.writeHead(404).end("not found");
    }
  });
}

function routeUrl(baseUrl: string, route: string): string {
  return `${baseUrl}/#${route}`;
}

function collector(page: any) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (error: Error) => pageErrors.push(error.message));
  page.on("console", (message: any) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (text.includes("NG0955")) return;
    consoleErrors.push(text.slice(0, 300));
  });
  return { pageErrors, consoleErrors };
}

async function waitForPage(page: any): Promise<void> {
  await page
    .locator(".docs-page, .docs-not-found, .docs-page-error")
    .first()
    .waitFor({ state: "visible", timeout: 20000 });
}

async function headingText(page: any): Promise<string> {
  const heading = page.locator("h1").first();
  await heading.waitFor({ state: "visible", timeout: 15000 });
  return (await heading.innerText()).trim();
}

async function openPalette(page: any): Promise<void> {
  await page.keyboard.press("/");
  await page
    .locator(".docs-palette")
    .first()
    .waitFor({ state: "visible", timeout: 5000 });
}

async function paletteInput(page: any): Promise<any> {
  return page.locator(".docs-palette-input").first();
}

async function analyze(page: any): Promise<any> {
  const { AxeBuilder } = axeModule();
  return new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
}

function snapshotFromSource(source: string): any {
  const marker = "JSON.parse(";
  const start = source.indexOf(marker);
  const end = source.lastIndexOf(")");
  assert.ok(
    start >= 0 && end > start,
    "served snapshot.js is not the expected JSON.parse wrapper"
  );
  return JSON.parse(JSON.parse(source.slice(start + marker.length, end)));
}

async function servedSnapshot(baseUrl: string): Promise<any> {
  const response = await fetch(`${baseUrl}/assets/docs/snapshot.js`);
  assert.equal(
    response.ok,
    true,
    `served snapshot.js returned HTTP ${response.status}`
  );
  return snapshotFromSource(await response.text());
}

type AggregateFailure = { name: string; reason: string };

async function captureInto(
  page: any,
  buckets: { pageErrors: string[]; consoleErrors: string[] }
): Promise<() => void> {
  const onPageError = (error: Error) => buckets.pageErrors.push(error.message);
  const onConsole = (message: any) => {
    if (message.type() === "error")
      buckets.consoleErrors.push(message.text().slice(0, 300));
  };
  page.on("pageerror", onPageError);
  page.on("console", onConsole);
  return () => {
    page.off("pageerror", onPageError);
    page.off("console", onConsole);
  };
}

function collectErrors(failures: AggregateFailure[], name: string, buckets: {
  pageErrors: string[];
  consoleErrors: string[];
}): void {
  if (buckets.pageErrors.length) {
    failures.push({
      name,
      reason: `page errors: ${JSON.stringify(buckets.pageErrors)}`,
    });
  }
  if (buckets.consoleErrors.length) {
    failures.push({
      name,
      reason: `console errors: ${JSON.stringify(buckets.consoleErrors)}`,
    });
  }
}

/**
 * Probe containment from inside a (possibly opaque-origin) iframe. Every
 * attempt to touch the parent window is wrapped so a `SecurityError` becomes
 * structured evidence instead of aborting the whole probe. Returns the frame's
 * own origin plus whether each parent access was blocked or accessible.
 */
async function containmentProbe(frame: any): Promise<{
  origin: string;
  parentLocation: string;
  parentLocalStorage: string;
  parentMarkerWrite: string;
  parentMarkerRead: string;
  frameElement: string | null;
  sandboxStrippable: boolean;
}> {
  return frame.evaluate(() => {
    const outcome = (run: () => unknown): string => {
      try {
        return `accessible:${typeof run()}`;
      } catch (error) {
        const name =
          error && typeof error === "object" && "name" in error
            ? String((error as { name?: unknown }).name)
            : "Error";
        return `blocked:${name}`;
      }
    };
    let frameElement: Element | null = null;
    try {
      frameElement = window.frameElement;
    } catch {
      frameElement = null;
    }
    let sandboxStrippable = false;
    try {
      if (frameElement) {
        frameElement.removeAttribute("sandbox");
        sandboxStrippable = !frameElement.hasAttribute("sandbox");
      }
    } catch {
      sandboxStrippable = false;
    }
    return {
      origin: String(window.origin),
      parentLocation: outcome(() => window.parent.location.href),
      parentLocalStorage: outcome(() => window.parent.localStorage),
      parentMarkerWrite: outcome(() => {
        (window.parent as unknown as Record<string, unknown>)[
          "__docafContainmentMarker"
        ] = "docaf";
        return "written";
      }),
      parentMarkerRead: outcome(
        () =>
          (window.parent as unknown as Record<string, unknown>)[
            "__docafContainmentMarker"
          ]
      ),
      frameElement: frameElement ? frameElement.tagName.toLowerCase() : null,
      sandboxStrippable,
    };
  });
}

async function main(): Promise<void> {
  await fs.mkdir(ARTIFACTS, { recursive: true });
  let server: any;
  let baseUrl = process.env.DOCS_BASE_URL;
  if (!baseUrl) {
    await fs.access(path.join(DOCS, "index.html"));
    server = staticServer(DOCS);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Static docs test server did not expose a port");
    baseUrl = `http://127.0.0.1:${address.port}`;
  }

  const { chromium } = playwright();
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
  });

  const results: Result[] = [];
  const test = async (
    name: string,
    run: (page: any) => Promise<Evidence>,
    options: {
      allowConsoleErrors?: RegExp[];
      viewport?: { width: number; height: number };
    } = {}
  ): Promise<void> => {
    if (
      process.env.ONLY &&
      !name.toLowerCase().includes(process.env.ONLY.toLowerCase())
    ) {
      return;
    }
    const context = await browser.newContext({
      viewport: options.viewport ?? DESKTOP,
    });
    const page = await context.newPage();
    const errors = collector(page);
    try {
      const evidence = await run(page);
      const allowed = options.allowConsoleErrors ?? [];
      const unexpectedConsoleErrors = errors.consoleErrors.filter(
        (message) => !allowed.some((pattern) => pattern.test(message))
      );
      assert.deepEqual(errors.pageErrors, [], "uncaught page errors");
      assert.deepEqual(unexpectedConsoleErrors, [], "console errors");
      results.push({ name, ok: true, evidence });
    } catch (error) {
      results.push({
        name,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      await context.close();
    }
  };

  try {
    // 1. Link integrity -----------------------------------------------------
    await test("nav link integrity: routes resolve to their page, tutorials and theming are single-encoded", async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await waitForPage(page);
      const navLinks: { href: string; text: string }[] = await page.$$eval(
        ".docs-nav a[href]",
        (links: any[]) =>
          links.map((link) => ({
            href: link.getAttribute("href") ?? "",
            text: (link.textContent ?? "").trim(),
          }))
      );
      assert.ok(navLinks.length > 0, "the sidebar rendered no navigation links");
      const doubleEncoded = navLinks.filter((link) =>
        link.href.includes("%2520")
      );
      assert.deepEqual(
        doubleEncoded,
        [],
        `nav links are double-encoded: ${JSON.stringify(doubleEncoded)}`
      );

      const tutorialLink = navLinks.find((link) =>
        link.text.includes("For Developers")
      );
      assert.ok(tutorialLink, "nav has no 'For Developers' tutorial link");
      assert.ok(
        tutorialLink!.href.includes("/tutorials/For%20Developers"),
        `tutorial nav link is not single-encoded: ${tutorialLink!.href}`
      );
      const themingLink = navLinks.find(
        (link) => link.text === "Theming" || link.href.endsWith("/theming")
      );
      assert.ok(themingLink, "nav has no Theming link");

      const sample = [tutorialLink!, themingLink!];
      const docsLinks = navLinks.filter(
        (link) =>
          link.href.includes("/docs/") &&
          !sample.some((entry) => entry.href === link.href)
      );
      for (const link of docsLinks.slice(0, 8)) sample.push(link);

      const visited: Record<string, { url: string; heading: string }> = {};
      for (const link of sample) {
        const href = link.href.startsWith("#") ? link.href : `#${link.href}`;
        await page.goto(`${baseUrl}/${href}`, { waitUntil: "networkidle" });
        await waitForPage(page);
        assert.equal(
          await page.locator(".docs-not-found").count(),
          0,
          `nav link "${link.text}" (${link.href}) resolved to the 404 view`
        );
        const heading = await headingText(page);
        assert.ok(heading.length > 0, `nav link "${link.text}" rendered no h1`);
        if (link === tutorialLink) {
          assert.equal(
            heading,
            "For Developers",
            `tutorial link resolved to "${heading}"`
          );
          assert.equal(
            await page.locator(".docs-home-page").count(),
            0,
            "tutorial link resolved to the Home page"
          );
        }
        if (link === themingLink) {
          assert.equal(heading, "Theming", `theming link resolved to "${heading}"`);
        }
        visited[link.href] = { url: page.url(), heading };
      }
      return {
        navLinks: navLinks.length,
        sampled: sample.length,
        tutorial: tutorialLink!.href,
        theming: themingLink!.href,
        visited,
      };
    });

    await test("search result routes resolve to the expected page", async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await waitForPage(page);
      await openPalette(page);
      const input = await paletteInput(page);
      await input.fill("Theming");
      const option = page
        .locator(".docs-palette-option", { hasText: "Theming" })
        .first();
      await option.waitFor({ state: "visible", timeout: 5000 });
      await page.keyboard.press("Enter");
      await page.waitForURL(/#\/theming$/, { timeout: 10000 });
      await waitForPage(page);
      const heading = await headingText(page);
      assert.equal(heading, "Theming", `search result resolved to "${heading}"`);
      assert.equal(
        await page.locator(".docs-not-found").count(),
        0,
        "search result resolved to the 404 view"
      );
      return { url: page.url(), heading };
    });

    // 2. Unknown route ------------------------------------------------------
    await test("unknown route renders the designed 404 view, not Home", async (page) => {
      await page.goto(routeUrl(baseUrl, NOT_FOUND_ROUTE), {
        waitUntil: "networkidle",
      });
      await waitForPage(page);
      const view = page.locator(".docs-not-found").first();
      await view.waitFor({ state: "visible", timeout: 10000 });
      const text = (await view.innerText()).trim();
      assert.ok(
        text.includes("DoesNotExist"),
        `404 view did not echo the unknown route: ${JSON.stringify(text)}`
      );
      assert.equal(
        await page.locator(".docs-home-page").count(),
        0,
        "unknown route silently rendered the Home page"
      );
      const searchAction = view.locator(".docs-not-found-search").first();
      assert.equal(
        await searchAction.count(),
        1,
        "404 view has no search action"
      );
      return { url: page.url(), text: text.slice(0, 400) };
    });

    // 3. @story -------------------------------------------------------------
    await test("@story renders a same-origin storybook iframe or a designed missing state with reader-facing copy", async (page) => {
      await page.goto(routeUrl(baseUrl, COMPONENT_ROUTE), {
        waitUntil: "networkidle",
      });
      await waitForPage(page);
      const section = page.locator(".docs-storybook").first();
      await section.waitFor({ state: "visible", timeout: 15000 });
      const text = (await section.innerText()).trim();
      const forbidden = /--storybook|--renderer|docaf build|npx docaf|\bCLI\b/i;
      assert.ok(
        !forbidden.test(text),
        `@story leaks developer CLI copy: ${JSON.stringify(text)}`
      );
      const iframe = section.locator("iframe").first();
      const missing = section.locator(".docs-storybook-missing").first();
      const hasIframe = (await iframe.count()) > 0;
      if (hasIframe) {
        await iframe.waitFor({ state: "attached", timeout: 10000 });
        const src = await iframe.getAttribute("src");
        const title = await iframe.getAttribute("title");
        assert.ok(src, "story iframe has no src");
        const resolved = new URL(src!, page.url());
        assert.equal(
          resolved.origin,
          new URL(baseUrl).origin,
          `story iframe is not same-origin: ${resolved.href}`
        );
        assert.ok(
          resolved.pathname.endsWith("/storybook/iframe.html"),
          `story iframe src is not the built storybook entry: ${resolved.href}`
        );
        assert.ok(title && title.trim().length > 0, "story iframe has no title");
        assert.equal(
          await missing.count(),
          0,
          "story rendered both an iframe and the missing state"
        );
        return { mode: "iframe", src: resolved.href, title };
      }
      await missing.waitFor({ state: "visible", timeout: 10000 });
      const missingText = (await missing.innerText()).trim();
      assert.ok(
        missingText.length > 0,
        "designed storybook-missing state has no copy"
      );
      return { mode: "missing", text: missingText.slice(0, 400) };
    }, {
      // Storybook's own preview runtime assets are same-origin but served from
      // inside a sandboxed iframe; their console noise is outside the docs
      // criterion and tracked by the dedicated story-render test below.
      allowConsoleErrors: [/storybook\//, /CORS policy/, /ERR_FAILED/],
    });

    await test("@story iframe actually renders the story content, not an opaque-origin script block", async (page) => {
      await page.goto(routeUrl(baseUrl, COMPONENT_ROUTE), {
        waitUntil: "networkidle",
      });
      await waitForPage(page);
      const iframe = page.locator(".docs-storybook iframe").first();
      if ((await iframe.count()) === 0) {
        const missing = page.locator(".docs-storybook-missing").first();
        await missing.waitFor({ state: "visible", timeout: 10000 });
        return { mode: "missing", httpFallback: true };
      }
      await iframe.waitFor({ state: "attached", timeout: 10000 });
      const handle = await iframe.elementHandle();
      const frame = await handle!.contentFrame();
      assert.ok(frame, "story iframe has no content frame");
      let state: Record<string, unknown> = {};
      try {
        await frame!.waitForSelector("#storybook-root, #storybook-docs", {
          timeout: 15000,
        });
        await page.waitForTimeout(1000);
        state = await frame!.evaluate(() => {
          const root = document.querySelector(
            "#storybook-root, #storybook-docs"
          ) as HTMLElement | null;
          const error = document.querySelector(
            ".sb-errordisplay:not([hidden])"
          ) as HTMLElement | null;
          const nopreview = document.querySelector(
            ".sb-nopreview:not([hidden])"
          ) as HTMLElement | null;
          return {
            text: (root?.innerText ?? "").trim().slice(0, 300),
            childCount: root?.childElementCount ?? 0,
            error: error ? (error.innerText ?? "").trim().slice(0, 300) : null,
            noPreview: Boolean(nopreview && nopreview.offsetParent !== null),
          };
        });
      } catch (error) {
        state = { frameError: error instanceof Error ? error.message : String(error) };
      }
      const rendered =
        Number(state.childCount ?? 0) > 0 ||
        String(state.text ?? "").trim().length > 0;
      assert.ok(
        rendered,
        `story iframe did not render its story content: ${JSON.stringify(state)}`
      );
      assert.equal(state.noPreview, false, "storybook rendered its No Preview state");
      return state;
    }, {
      allowConsoleErrors: [/storybook\//, /CORS policy/, /ERR_FAILED/],
    });

    await test("@story same-origin preview is sandboxed to an opaque origin and cannot reach the docs parent", async (page) => {
      await page.goto(routeUrl(baseUrl, COMPONENT_ROUTE), {
        waitUntil: "networkidle",
      });
      await waitForPage(page);
      const iframe = page.locator(".docs-storybook iframe").first();
      if ((await iframe.count()) === 0) {
        const missing = page.locator(".docs-storybook-missing").first();
        await missing.waitFor({ state: "visible", timeout: 10000 });
        // No live preview in this build. Report that explicitly instead of
        // silently claiming containment for a frame that never loaded.
        return { mode: "missing", contained: null };
      }
      await iframe.waitFor({ state: "attached", timeout: 10000 });

      // 5. The declarative sandbox must not grant same-origin.
      const sandbox = (await iframe.getAttribute("sandbox")) ?? "";
      const tokens = sandbox.split(/\s+/).filter(Boolean);
      assert.ok(
        tokens.includes("allow-scripts"),
        `story iframe sandbox does not allow scripts: ${JSON.stringify(sandbox)}`
      );
      assert.ok(
        !tokens.includes("allow-same-origin"),
        `story iframe sandbox grants allow-same-origin: ${JSON.stringify(sandbox)}`
      );

      // 3. The frame must render, so the containment checks below run against a
      // live document rather than an inert, blocked frame.
      const handle = await iframe.elementHandle();
      const frame = await handle!.contentFrame();
      assert.ok(frame, "story iframe has no content frame");
      await frame!.waitForSelector("#storybook-root, #storybook-docs", {
        timeout: 15000,
      });
      await page.waitForTimeout(500);

      // 4. Runtime containment from inside the frame.
      const probe = await containmentProbe(frame);
      assert.equal(
        probe.origin,
        "null",
        `story frame origin is not opaque: ${probe.origin}`
      );
      assert.match(
        probe.parentLocation,
        /^blocked:/,
        `frame read window.parent.location.href: ${probe.parentLocation}`
      );
      assert.match(
        probe.parentLocalStorage,
        /^blocked:/,
        `frame reached window.parent.localStorage: ${probe.parentLocalStorage}`
      );
      assert.match(
        probe.parentMarkerWrite,
        /^blocked:/,
        `frame wrote a marker on window.parent: ${probe.parentMarkerWrite}`
      );
      assert.match(
        probe.parentMarkerRead,
        /^blocked:/,
        `frame read a marker on window.parent: ${probe.parentMarkerRead}`
      );
      assert.ok(
        probe.frameElement === null || probe.sandboxStrippable === false,
        `frame can reach its frameElement and strip sandbox: ${JSON.stringify(
          probe
        )}`
      );

      // Calibration: run the same probe against two throwaway srcdoc frames in
      // this same-origin page. The `allow-scripts` frame must be opaque and
      // contained; the `allow-scripts allow-same-origin` frame must be flagged
      // as escapable. This proves the probe would fail the real frame if its
      // sandbox regressed to allow-same-origin, instead of passing vacuously.
      await page.evaluate(() => {
        const make = (id: string, sandbox: string): void => {
          const calibration = document.createElement("iframe");
          calibration.id = id;
          calibration.setAttribute("sandbox", sandbox);
          calibration.srcdoc =
            "<!doctype html><html><body><p>containment calibration</p></body></html>";
          document.body.appendChild(calibration);
        };
        make("__docaf_containment_opaque", "allow-scripts");
        make(
          "__docaf_containment_escapable",
          "allow-scripts allow-same-origin"
        );
      });
      try {
        const opaqueHandle = await page
          .locator("#__docaf_containment_opaque")
          .elementHandle();
        const escapableHandle = await page
          .locator("#__docaf_containment_escapable")
          .elementHandle();
        const opaqueFrame = await opaqueHandle!.contentFrame();
        const escapableFrame = await escapableHandle!.contentFrame();
        assert.ok(
          opaqueFrame && escapableFrame,
          "containment calibration frames did not load"
        );
        await opaqueFrame!.waitForSelector("p", { timeout: 10000 });
        await escapableFrame!.waitForSelector("p", { timeout: 10000 });
        const opaqueProbe = await containmentProbe(opaqueFrame);
        const escapableProbe = await containmentProbe(escapableFrame);
        const docsOrigin = new URL(baseUrl!).origin;

        assert.equal(
          opaqueProbe.origin,
          "null",
          `calibration opaque frame origin is not opaque: ${opaqueProbe.origin}`
        );
        assert.equal(
          escapableProbe.origin,
          docsOrigin,
          `calibration allow-same-origin frame is not same-origin: ${escapableProbe.origin}`
        );
        assert.match(
          escapableProbe.parentLocation,
          /^accessible:/,
          `probe missed parent.location in an allow-same-origin frame: ${JSON.stringify(
            escapableProbe
          )}`
        );
        assert.match(
          escapableProbe.parentLocalStorage,
          /^accessible:/,
          `probe missed parent.localStorage in an allow-same-origin frame: ${JSON.stringify(
            escapableProbe
          )}`
        );
        assert.match(
          escapableProbe.parentMarkerWrite,
          /^accessible:/,
          `probe missed parent marker writes in an allow-same-origin frame: ${JSON.stringify(
            escapableProbe
          )}`
        );
        assert.equal(
          escapableProbe.sandboxStrippable,
          true,
          `probe missed sandbox stripping in an allow-same-origin frame: ${JSON.stringify(
            escapableProbe
          )}`
        );
        assert.match(
          opaqueProbe.parentLocation,
          /^blocked:/,
          `calibration opaque frame reached parent.location: ${JSON.stringify(
            opaqueProbe
          )}`
        );
        assert.match(
          opaqueProbe.parentMarkerWrite,
          /^blocked:/,
          `calibration opaque frame wrote to parent: ${JSON.stringify(
            opaqueProbe
          )}`
        );

        return {
          mode: "contained",
          src: await iframe.getAttribute("src"),
          sandbox,
          probe,
          calibration: { opaque: opaqueProbe, escapable: escapableProbe },
        };
      } finally {
        await page.evaluate(() => {
          document.getElementById("__docaf_containment_opaque")?.remove();
          document
            .getElementById("__docaf_containment_escapable")
            ?.remove();
        });
      }
    }, {
      allowConsoleErrors: [/storybook\//, /CORS policy/, /ERR_FAILED/],
    });

    // 4. @component ---------------------------------------------------------
    await test("@component renders a live component or a designed unavailable card, never an empty stage", async (page) => {
      await page.goto(routeUrl(baseUrl, COMPONENT_ROUTE), {
        waitUntil: "networkidle",
      });
      await waitForPage(page);
      const preview = page.locator(".docs-preview").first();
      await preview.waitFor({ state: "visible", timeout: 15000 });
      const stage = preview.locator(".docs-preview-stage").first();
      await stage.waitFor({ state: "visible", timeout: 10000 });
      const unavailable = preview.locator(".docs-preview-unavailable").first();
      const hasUnavailable = (await unavailable.count()) > 0;
      const hostChildren = await preview
        .locator(".docs-preview-host > *")
        .count();
      const stageHtml = (await stage.innerHTML()).trim();
      assert.ok(
        hasUnavailable || hostChildren > 0,
        `component preview stage is empty (no card, no rendered child): ${stageHtml.slice(
          0,
          200
        )}`
      );
      let unavailableText: string | null = null;
      if (hasUnavailable) {
        unavailableText = (await unavailable.innerText()).trim();
        assert.ok(
          unavailableText.length > 0,
          "designed preview-unavailable card has no copy"
        );
      }
      return {
        mode: hasUnavailable ? "unavailable" : "rendered",
        hostChildren,
        card: unavailableText,
      };
    }, {
      // The same page also renders the @story section; its sandboxed preview
      // asset noise is outside this criterion and tracked separately above.
      allowConsoleErrors: [/storybook\//, /CORS policy/, /ERR_FAILED/],
    });

    // 5. Mobile Mermaid -----------------------------------------------------
    await test("Mermaid at 390px keeps labels readable or scrollable, exposes a text fallback and a specific aria-label", async (page) => {
      await page.setViewportSize(MOBILE);
      await page.goto(routeUrl(baseUrl, MERMAID_ROUTE), {
        waitUntil: "networkidle",
      });
      await waitForPage(page);
      const figure = page.locator(".docs-mermaid svg").first();
      await figure.waitFor({ state: "visible", timeout: 20000 });
      const state = await page.evaluate(() => {
        const svg = document.querySelector(".docs-mermaid svg");
        const container = svg?.closest(".docs-mermaid") as HTMLElement | null;
        const label = svg?.getAttribute("aria-label") ?? null;
        const role = svg?.getAttribute("role") ?? null;
        const texts = Array.from(svg?.querySelectorAll("text") ?? []);
        const fontSizes = texts.map((node) =>
          parseFloat(getComputedStyle(node).fontSize || "0")
        );
        const textFallback = document.querySelector(
          ".docs-mermaid-text"
        ) as HTMLDetailsElement | null;
        const fallbackSource =
          textFallback?.querySelector("code")?.textContent ?? "";
        const toolbar = document.querySelector(".docs-mermaid-toolbar");
        const fullscreen = document.querySelector(".docs-mermaid-fullscreen");
        return {
          label,
          role,
          maxFontSize: fontSizes.length ? Math.max(...fontSizes) : 0,
          textCount: texts.length,
          scrollWidth: container?.scrollWidth ?? 0,
          clientWidth: container?.clientWidth ?? 0,
          overflowX: container ? getComputedStyle(container).overflowX : "",
          hasToolbar: Boolean(toolbar),
          hasFullscreen: Boolean(fullscreen),
          fallbackSource,
        };
      });
      assert.equal(state.role, "img", `mermaid svg has no img role: ${JSON.stringify(state)}`);
      assert.ok(state.label, "mermaid svg has no aria-label");
      assert.ok(
        !/^(mermaid diagram|diagram)?$/i.test(state.label!.trim()),
        `mermaid svg uses a generic aria-label: ${state.label}`
      );
      assert.ok(
        /diagram|chart|graph|map|timeline|journey|architecture/i.test(state.label!),
        `mermaid svg aria-label is not diagram-specific: ${state.label}`
      );
      assert.ok(
        state.fallbackSource.trim().length > 0,
        "mermaid text fallback has no source"
      );
      const scrollable = state.scrollWidth > state.clientWidth + 1;
      assert.ok(
        state.maxFontSize >= 11 || scrollable || state.hasFullscreen,
        `mermaid labels are too small and not reachable: ${JSON.stringify(state)}`
      );
      return state;
    });

    // 6. Search palette -----------------------------------------------------
    await test("search palette opens with '/', has combobox/listbox ARIA, groups, highlights and arrow navigation", async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await waitForPage(page);
      await openPalette(page);
      const input = await paletteInput(page);
      assert.equal(await input.getAttribute("role"), "combobox");
      const controls = await input.getAttribute("aria-controls");
      assert.ok(controls, "palette combobox has no aria-controls");
      const listbox = page.locator(`#${controls}`).first();
      assert.equal(await listbox.getAttribute("role"), "listbox");

      await input.fill("Service");
      await page
        .locator(".docs-palette-option")
        .first()
        .waitFor({ state: "visible", timeout: 5000 });
      const groups = await page.locator(".docs-palette-group").count();
      assert.ok(groups >= 1, "palette results are not grouped");
      const options = page.locator(".docs-palette-option");
      const optionCount = await options.count();
      assert.ok(optionCount >= 1, "palette rendered no options");
      const marks = await page.locator(".docs-palette-option mark").count();
      assert.ok(marks >= 1, "palette did not highlight the match");
      const firstActive = await input.getAttribute("aria-activedescendant");
      assert.ok(firstActive, "palette combobox has no aria-activedescendant");
      const before = await input.getAttribute("aria-activedescendant");
      assert.ok(
        optionCount >= 2,
        `palette needs at least two options for arrow navigation, got ${optionCount}`
      );
      await page.keyboard.press("ArrowDown");
      await page.waitForFunction(
        (previous: string | null) =>
          document
            .querySelector(".docs-palette-input")
            ?.getAttribute("aria-activedescendant") !== previous,
        before,
        { timeout: 5000 }
      );
      const after = await input.getAttribute("aria-activedescendant");
      assert.notEqual(
        before,
        after,
        "ArrowDown did not move the active palette option"
      );
      const selected = await page
        .locator('.docs-palette-option[aria-selected="true"]')
        .count();
      assert.equal(selected, 1, "exactly one palette option must be aria-selected");
      await page.keyboard.press("Escape");
      await page
        .locator(".docs-palette")
        .first()
        .waitFor({ state: "detached", timeout: 5000 });
      return { groups, optionCount, marks, before, after };
    });

    await test("search palette opens with Cmd/Ctrl-K", async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await waitForPage(page);
      await page.keyboard.press("Control+K");
      await page
        .locator(".docs-palette")
        .first()
        .waitFor({ state: "visible", timeout: 5000 });
      const focused = await page.evaluate(() =>
        document.activeElement?.classList.contains("docs-palette-input")
      );
      assert.equal(focused, true, "palette did not focus its combobox input");
      return { focused };
    });

    await test("search palette shows a designed no-match state", async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await waitForPage(page);
      await openPalette(page);
      const input = await paletteInput(page);
      await input.fill("zzzzzznotasymbol");
      const empty = page.locator(".docs-palette-empty").first();
      await empty.waitFor({ state: "visible", timeout: 5000 });
      const text = (await empty.innerText()).trim();
      assert.ok(
        text.includes("No matches"),
        `no-match state copy is missing: ${JSON.stringify(text)}`
      );
      return { text: text.slice(0, 200) };
    });

    await test("search palette Escape closes and restores focus", async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await waitForPage(page);
      const trigger = page
        .locator('.docs-header-action[aria-label="Open documentation search"]')
        .first();
      await trigger.focus();
      await page.keyboard.press("Enter");
      await page
        .locator(".docs-palette")
        .first()
        .waitFor({ state: "visible", timeout: 5000 });
      await page.keyboard.press("Escape");
      await page
        .locator(".docs-palette")
        .first()
        .waitFor({ state: "detached", timeout: 5000 });
      const restored = await page.evaluate(
        () =>
          document.activeElement?.getAttribute("aria-label") ??
          document.activeElement?.className ??
          ""
      );
      assert.ok(
        String(restored).includes("Open documentation search"),
        `focus was not restored to the search trigger: ${restored}`
      );
      return { restored };
    });

    await test("mobile header search action opens the palette", async (page) => {
      await page.setViewportSize(MOBILE);
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await waitForPage(page);
      const trigger = page
        .locator('.docs-header-action[aria-label="Open documentation search"]')
        .first();
      await trigger.click();
      await page
        .locator(".docs-palette")
        .first()
        .waitFor({ state: "visible", timeout: 5000 });
      const focused = await page.evaluate(() =>
        document.activeElement?.classList.contains("docs-palette-input")
      );
      assert.equal(focused, true, "mobile search did not focus the palette input");
      return { focused };
    });

    // 7. Boot ---------------------------------------------------------------
    await test("boot ships the skeleton and fetches only snapshot.js, never snapshot.json", async (page) => {
      const htmlResponse = await page.request.get(`${baseUrl}/`);
      const html = await htmlResponse.text();
      assert.ok(
        html.includes("docs-boot-skeleton"),
        "served index.html has no .docs-boot-skeleton"
      );
      assert.ok(
        html.includes("assets/docs/snapshot.js"),
        "served index.html does not load assets/docs/snapshot.js"
      );
      assert.ok(
        !html.includes("snapshot.json"),
        "served index.html still references snapshot.json"
      );
      const requests: string[] = [];
      page.on("request", (request: any) => requests.push(request.url()));
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await waitForPage(page);
      const snapshotJson = requests.filter((url) =>
        url.includes("snapshot.json")
      );
      assert.deepEqual(
        snapshotJson,
        [],
        `runtime still fetched snapshot.json: ${snapshotJson.join(", ")}`
      );
      assert.ok(
        requests.some((url) => url.includes("assets/docs/snapshot.js")),
        "runtime never fetched assets/docs/snapshot.js"
      );
      const skeleton = await page.evaluate(() => {
        const element = document.querySelector(".docs-boot-skeleton");
        if (!element) return { present: false, hidden: true };
        return {
          present: true,
          hidden:
            element.hasAttribute("hidden") ||
            getComputedStyle(element).display === "none",
        };
      });
      assert.ok(
        !skeleton.present || skeleton.hidden,
        "boot skeleton is still visible after the app rendered"
      );
      return { requests: requests.length, snapshotJson, skeleton };
    });

    // 8. Mobile drawer ------------------------------------------------------
    await test("mobile drawer is a modal dialog with focus trap, scroll lock, Escape/backdrop close and focus restore", async (page) => {
      await page.setViewportSize(MOBILE);
      await page.goto(routeUrl(baseUrl, CLASS_ROUTE), {
        waitUntil: "networkidle",
      });
      await waitForPage(page);
      const toggle = page.locator(".docs-drawer-toggle").first();
      await toggle.waitFor({ state: "visible", timeout: 5000 });
      await toggle.click();
      const panel = page.locator("#docs-sidebar-panel");
      await panel.waitFor({ state: "visible", timeout: 5000 });
      await panel
        .locator(".docs-nav")
        .first()
        .waitFor({ state: "visible", timeout: 10000 });
      await panel
        .locator('a[href], button:not([disabled]), input:not([disabled])')
        .first()
        .waitFor({ state: "visible", timeout: 10000 });
      assert.equal(await panel.getAttribute("role"), "dialog");
      assert.equal(await panel.getAttribute("aria-modal"), "true");
      const locked = await page.evaluate(() => document.body.style.overflow);
      assert.equal(locked, "hidden", "drawer did not lock body scroll");
      const focusInside = await page.evaluate(() => {
        const panel = document.getElementById("docs-sidebar-panel");
        return Boolean(panel && document.activeElement && panel.contains(document.activeElement));
      });
      assert.equal(focusInside, true, "drawer did not move focus into the panel");

      const trap = await page.evaluate(() => {
        const panel = document.getElementById("docs-sidebar-panel")!;
        const focusable = Array.from(
          panel.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((element) => element.getClientRects().length > 0);
        const describe = (element?: HTMLElement) =>
          element
            ? `${element.tagName.toLowerCase()}:${(
                element.getAttribute("aria-label") ??
                element.getAttribute("placeholder") ??
                element.textContent ??
                ""
              )
                .trim()
                .slice(0, 40)}`
            : null;
        return {
          count: focusable.length,
          first: describe(focusable[0]),
          last: describe(focusable[focusable.length - 1]),
        };
      });
      const diagnostic = await page.evaluate(() => {
        const panel = document.getElementById("docs-sidebar-panel")!;
        const all = Array.from(
          panel.querySelectorAll(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        );
        const style = getComputedStyle(panel);
        const rect = panel.getBoundingClientRect();
        return {
          total: all.length,
          withRects: all.filter((element) => element.getClientRects().length > 0)
            .length,
          hidden: all
            .filter((element) => element.getClientRects().length === 0)
            .slice(0, 6)
            .map((element) => element.outerHTML.slice(0, 120)),
          display: style.display,
          visibility: style.visibility,
          rect: { width: rect.width, height: rect.height },
          text: panel.innerText.slice(0, 300),
        };
      });
      assert.ok(
        trap.count >= 1,
        `drawer panel has no focusable elements: ${JSON.stringify({
          trap,
          diagnostic,
        })}`
      );
      const focusInPanel = async (index: "first" | "last"): Promise<void> => {
        await page.evaluate((which: string) => {
          const panel = document.getElementById("docs-sidebar-panel")!;
          const focusable = Array.from(
            panel.querySelectorAll<HTMLElement>(
              'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )
          ).filter((element) => element.getClientRects().length > 0);
          const target = which === "first" ? focusable[0] : focusable[focusable.length - 1];
          target.focus();
        }, index);
      };
      const activeRole = async (index: "first" | "last"): Promise<boolean> =>
        page.evaluate((which: string) => {
          const panel = document.getElementById("docs-sidebar-panel")!;
          const focusable = Array.from(
            panel.querySelectorAll<HTMLElement>(
              'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
            )
          ).filter((element) => element.getClientRects().length > 0);
          const target = which === "first" ? focusable[0] : focusable[focusable.length - 1];
          return document.activeElement === target;
        }, index);
      await focusInPanel("last");
      await page.keyboard.press("Tab");
      assert.equal(
        await activeRole("first"),
        true,
        "Tab on the last drawer element did not wrap to the first"
      );
      await focusInPanel("first");
      await page.keyboard.press("Shift+Tab");
      assert.equal(
        await activeRole("last"),
        true,
        "Shift+Tab on the first drawer element did not wrap to the last"
      );
      await page.keyboard.press("Escape");
      await panel.waitFor({ state: "hidden", timeout: 5000 });
      const restored = await page.evaluate(
        () => document.activeElement?.classList.contains("docs-drawer-toggle")
      );
      assert.equal(restored, true, "Escape did not restore focus to the drawer toggle");
      const unlocked = await page.evaluate(() => document.body.style.overflow);
      assert.equal(unlocked, "", "drawer did not release body scroll lock");

      await toggle.click();
      await panel.waitFor({ state: "visible", timeout: 5000 });
      const scrim = page.locator(".docs-drawer-scrim").first();
      await scrim.waitFor({ state: "visible", timeout: 5000 });
      const scrimBox = await scrim.boundingBox();
      await scrim.click({
        position: {
          x: Math.max(10, (scrimBox?.width ?? MOBILE.width) - 10),
          y: Math.max(10, (scrimBox?.height ?? MOBILE.height) / 2),
        },
      });
      await panel.waitFor({ state: "hidden", timeout: 5000 });
      return { trap, locked, restored, unlocked };
    });

    // 9. axe-core -----------------------------------------------------------
    await test("axe-core finds 0 WCAG 2.1 A/AA + best-practice violations on home, class, component, tutorial, 404 and search at 1440 and 390", async (page) => {
      const states: {
        name: string;
        route: string;
        viewport: { width: number; height: number };
        search?: boolean;
      }[] = [];
      for (const viewport of [DESKTOP, MOBILE]) {
        const suffix = `${viewport.width}`;
        states.push({ name: `home@${suffix}`, route: HOME, viewport });
        states.push({ name: `class@${suffix}`, route: CLASS_ROUTE, viewport });
        states.push({
          name: `component@${suffix}`,
          route: COMPONENT_ROUTE,
          viewport,
        });
        states.push({
          name: `tutorial@${suffix}`,
          route: TUTORIAL_ROUTE,
          viewport,
        });
        states.push({
          name: `not-found@${suffix}`,
          route: NOT_FOUND_ROUTE,
          viewport,
        });
        states.push({
          name: `search@${suffix}`,
          route: HOME,
          viewport,
          search: true,
        });
      }
      const observed: Record<string, { count: number; ids: string[] }> = {};
      const failures: { state: string; message: string }[] = [];
      for (const state of states) {
        await page.setViewportSize(state.viewport);
        // Hash-only route changes do not reload the document, so reset to a
        // blank document between states to avoid leaking palette/drawer state
        // from one accessibility state into the next.
        await page.goto("about:blank");
        await page.goto(routeUrl(baseUrl, state.route), {
          waitUntil: "networkidle",
        });
        await waitForPage(page);
        if (state.search) await openPalette(page);
        const analysis = await analyze(page);
        observed[state.name] = {
          count: analysis.violations.length,
          ids: analysis.violations.map((violation: any) => violation.id),
        };
        if (analysis.violations.length) {
          failures.push({
            state: state.name,
            message: axeFailure(analysis.violations),
          });
        }
      }
      assert.deepEqual(
        failures,
        [],
        `axe found violations: ${failures
          .map((failure) => `${failure.state}: ${failure.message}`)
          .join(" | ")}`
      );
      return observed;
    });

    // 10. Home --------------------------------------------------------------
    await test("home is <= 6000px at 1440 and contains no 'Classs' typo", async (page) => {
      await page.goto(baseUrl, { waitUntil: "networkidle" });
      await waitForPage(page);
      await page
        .locator(".docs-home-page")
        .first()
        .waitFor({ state: "visible", timeout: 10000 });
      const height = await page.evaluate(() => ({
        scrollHeight: document.documentElement.scrollHeight,
        bodyHeight: document.body.scrollHeight,
      }));
      assert.ok(
        height.scrollHeight <= 6000,
        `home page is ${height.scrollHeight}px tall at 1440 (limit 6000)`
      );
      const rendered = await page.evaluate(() => document.body.innerText);
      assert.ok(
        !rendered.includes("Classs"),
        "rendered home page still contains the 'Classs' typo"
      );
      const mainResponse = await page.request.get(`${baseUrl}/main.js`);
      const main = await mainResponse.text();
      assert.ok(
        !main.includes("Classs"),
        "served main.js bundle still contains the 'Classs' typo"
      );
      return { ...height, limit: 6000 };
    });

    // 11. Aggregate @component coverage ------------------------------------
    await test("all 38 component pages render a meaningful or designed-unavailable preview stage, never an error, an empty stage, or a page/console error", async (page) => {
      const snapshot = await servedSnapshot(baseUrl!);
      const componentPages = snapshot.tables.pages
        .filter((entry: any) => entry.kind === "component")
        .sort((left: any, right: any) => left.route.localeCompare(right.route));
      const componentByName = new Map<string, any>(
        snapshot.tables.components.map((entry: any) => [entry.name, entry])
      );
      const nativePreviewComponents = new Set<string>(
        snapshot.tables.componentPreviews
          .filter((entry: any) => entry.kind === "native")
          .map((entry: any) => entry.componentUid)
      );
      assert.ok(
        componentPages.length >= 38,
        `served snapshot has ${componentPages.length} kind:"component" pages, expected at least 38`
      );

      const failures: AggregateFailure[] = [];
      const observed: any[] = [];
      for (const entry of componentPages) {
        const buckets = { pageErrors: [] as string[], consoleErrors: [] as string[] };
        const stop = await captureInto(page, buckets);
        try {
          await page.goto("about:blank");
          await page.goto(routeUrl(baseUrl!, entry.route), {
            waitUntil: "networkidle",
          });
          await waitForPage(page);
          await page.waitForTimeout(1000);

          const component = componentByName.get(entry.title);
          const expectsNative = Boolean(
            component && nativePreviewComponents.has(component.uid)
          );
          const previewCount = await page.locator(".docs-preview").count();
          const stageCount = await page.locator(".docs-preview-stage").count();
          const errorCount = await page.locator(".docs-preview-error").count();
          const unavailableCount = await page
            .locator(".docs-preview-unavailable")
            .count();
          const hostCount = await page.locator(".docs-preview-host > *").count();
          let stageHeight = 0;
          if (stageCount) {
            const box = await page
              .locator(".docs-preview-stage")
              .first()
              .boundingBox();
            stageHeight = box?.height ?? 0;
          }

          if (errorCount > 0) {
            failures.push({
              name: entry.route,
              reason: `${errorCount} .docs-preview-error element(s) rendered`,
            });
          }
          if (expectsNative && stageCount < 1) {
            failures.push({
              name: entry.route,
              reason: "snapshot declares a native preview but no .docs-preview-stage rendered",
            });
          }
          if (stageCount > 0) {
            if (unavailableCount === 0 && hostCount === 0) {
              failures.push({
                name: entry.route,
                reason: "preview stage is blank (no rendered host child and no designed unavailable card)",
              });
            }
            if (stageHeight <= 0) {
              failures.push({
                name: entry.route,
                reason: `preview stage has zero height (${stageHeight}px)`,
              });
            }
          }
          collectErrors(failures, entry.route, buckets);
          observed.push({
            route: entry.route,
            expectsNative,
            previewCount,
            stageCount,
            errorCount,
            unavailableCount,
            hostCount,
            stageHeight,
            pageErrors: buckets.pageErrors,
            consoleErrors: buckets.consoleErrors,
          });
        } finally {
          stop();
        }
      }

      assert.deepEqual(
        failures,
        [],
        `component page aggregate failures: ${JSON.stringify(
          failures.slice(0, 12),
          null,
          2
        )}`
      );
      return {
        pages: observed.length,
        renderedPreviews: observed.filter(
          (entry) => entry.unavailableCount === 0 && entry.hostCount > 0
        ).length,
        designedUnavailablePreviews: observed.filter(
          (entry) => entry.unavailableCount > 0
        ).length,
        observed,
      };
    });

    // 12. Aggregate @story coverage ----------------------------------------
    await test("all 37 @story iframeUrls render real storybook content and show no error/no-preview state or page/console errors", async (page) => {
      const snapshot = await servedSnapshot(baseUrl!);
      const stories = snapshot.tables.componentPreviews
        .filter((entry: any) => entry.kind === "storybook" && entry.iframeUrl)
        .sort((left: any, right: any) => left.name.localeCompare(right.name));
      const uniqueUrls = new Set(
        stories.map((entry: any) => new URL(entry.iframeUrl, `${baseUrl}/`).href)
      );
      assert.ok(
        stories.length >= 37,
        `served snapshot has ${stories.length} kind:"storybook" previews with an iframeUrl, expected at least 37`
      );
      assert.equal(
        uniqueUrls.size,
        stories.length,
        `story iframeUrls are not unique (${uniqueUrls.size} unique of ${stories.length})`
      );

      const failures: AggregateFailure[] = [];
      const observed: any[] = [];
      for (const story of stories) {
        const buckets = { pageErrors: [] as string[], consoleErrors: [] as string[] };
        const stop = await captureInto(page, buckets);
        try {
          const url = new URL(story.iframeUrl, `${baseUrl}/`).href;
          await page.goto("about:blank");
          await page.goto(url, { waitUntil: "networkidle" });
          await page.waitForSelector("#storybook-root, #storybook-docs", {
            state: "attached",
            timeout: 15000,
          });
          await page.waitForTimeout(900);

          const state = await page.evaluate(() => {
            const visible = (element: Element | null): boolean => {
              if (!element) return false;
              const rect = element.getBoundingClientRect();
              const style = getComputedStyle(element);
              return (
                rect.width > 0 &&
                rect.height > 0 &&
                style.display !== "none" &&
                style.visibility !== "hidden" &&
                !element.hasAttribute("hidden")
              );
            };
            const root = document.querySelector(
              "#storybook-root, #storybook-docs"
            ) as HTMLElement | null;
            const error = document.querySelector(".sb-errordisplay");
            const noPreview = document.querySelector(".sb-nopreview");
            const text = (root?.innerText ?? "").trim();
            return {
              rootVisible: visible(root),
              childCount: root?.childElementCount ?? 0,
              textLength: text.length,
              text: text.slice(0, 200),
              errorVisible: visible(error),
              errorText: error
                ? (error as HTMLElement).innerText.trim().slice(0, 200)
                : null,
              noPreviewVisible: visible(noPreview),
            };
          });

          const nonEmpty =
            state.rootVisible && (state.textLength > 0 || state.childCount > 0);
          if (!nonEmpty) {
            failures.push({
              name: story.name,
              reason: `#storybook-root is empty or invisible: ${JSON.stringify({
                rootVisible: state.rootVisible,
                childCount: state.childCount,
                textLength: state.textLength,
              })}`,
            });
          }
          if (state.errorVisible) {
            failures.push({
              name: story.name,
              reason: `.sb-errordisplay is visible: ${JSON.stringify(
                state.errorText
              )}`,
            });
          }
          if (state.noPreviewVisible) {
            failures.push({
              name: story.name,
              reason: ".sb-nopreview is visible",
            });
          }
          collectErrors(failures, story.name, buckets);
          observed.push({
            name: story.name,
            url,
            rootVisible: state.rootVisible,
            childCount: state.childCount,
            textLength: state.textLength,
            text: state.text,
            errorVisible: state.errorVisible,
            noPreviewVisible: state.noPreviewVisible,
            pageErrors: buckets.pageErrors,
            consoleErrors: buckets.consoleErrors,
          });
        } finally {
          stop();
        }
      }

      assert.deepEqual(
        failures,
        [],
        `story aggregate failures: ${JSON.stringify(
          failures.slice(0, 12),
          null,
          2
        )}`
      );
      return { stories: observed.length, observed };
    });
  } finally {
    await browser.close();
    if (server)
      await new Promise<void>((resolve, reject) =>
        server.close((error: any) => (error ? reject(error) : resolve()))
      );
  }

  const failed = results.filter((result) => !result.ok);
  const summary = {
    url: baseUrl,
    generatedAt: new Date().toISOString(),
    passed: results.length - failed.length,
    failed: failed.length,
    results,
  };
  await fs.writeFile(
    path.join(ARTIFACTS, "generated-site-results.json"),
    JSON.stringify(summary, null, 2),
    "utf8"
  );
  process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
  if (failed.length) process.exitCode = 1;
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.stack : error}\n`);
  process.exitCode = 1;
});
