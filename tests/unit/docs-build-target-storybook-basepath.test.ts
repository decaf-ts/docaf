import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { AngularDocsBuildTarget } from "../../src/build/AngularDocsBuildTarget";
import type {
  DocsBuildContext,
  DocsConfig,
} from "../../src/build/DocsBuildTarget";
import type { DocsSnapshotV1 } from "../../src/snapshot";
import {
  REPO_ROOT,
  cleanupTempDirs,
  makeTempDir,
  writeFile,
} from "../support/harness";
import { cloneFixture } from "./support/fixtures";

jest.setTimeout(120_000);

interface Project {
  root: string;
  snapshotPath: string;
  context: DocsBuildContext;
}

interface PrivateRun {
  run(...args: unknown[]): Promise<void>;
}

function storybookSnapshot(): DocsSnapshotV1 {
  const snapshot = cloneFixture();
  const preview = snapshot.tables.componentPreviews[0];
  preview.kind = "storybook";
  preview.entry = "widget--primary";
  delete preview.iframeUrl;
  // A second storybook preview proves `wireStorybook` rewrites every entry,
  // not just the first one, to the configured catalog prefix.
  snapshot.tables.componentPreviews.push({
    ...snapshot.tables.componentPreviews[0],
    uid: "component-preview:fixture:second",
    name: "second",
    entry: "widget--secondary",
  });
  // prepare() appends a generated "Theming" page that references the shared
  // page layout; register it so the snapshot validates during emitStaticPages.
  snapshot.tables.layouts.push({
    uid: "layout:docs.layout.page",
    name: "docs.layout.page",
    tag: "docs.layout.page",
    title: "Page",
    order: 0,
    slots: ["main"],
    children: [],
    config: {},
  } as (typeof snapshot.tables.layouts)[number]);
  return snapshot;
}

function project(
  prefix: string,
  snapshot: DocsSnapshotV1,
  output: DocsConfig["output"]
): Project {
  const root = makeTempDir(prefix);
  writeFile(root, "package.json", JSON.stringify({ name: "docs-fixture" }));
  writeFile(
    root,
    "storybook-static/iframe.html",
    "<!doctype html><html><body>stub storybook</body></html>"
  );
  const snapshotPath = path.join(root, "snapshot.json");
  fs.writeFileSync(snapshotPath, JSON.stringify(snapshot));
  return {
    root,
    snapshotPath,
    context: {
      projectRoot: root,
      outputDirectory: path.join(root, "out"),
      snapshotPath,
      config: {
        project: { name: "docs-fixture", version: "1.0.0" },
        output,
      },
      components: [],
      previews: [],
      layouts: [],
    },
  };
}

function targetFor(): AngularDocsBuildTarget {
  return new AngularDocsBuildTarget({
    packageRoot: REPO_ROOT,
    configuration: "development",
  });
}

/**
 * Drives `prepare()` and `build()` end-to-end without invoking a real Angular
 * build: the spawned `ng build` process is stubbed, while a fake
 * `.docaf-angular-app/dist/browser` is populated (including the scaffold's
 * `public` assets) so `copyDist()` runs for real against on-disk output.
 */
async function buildFixture(
  target: AngularDocsBuildTarget,
  fixture: Project
): Promise<void> {
  await target.prepare(fixture.context);
  const appDir = path.join(
    fixture.context.outputDirectory,
    ".docaf-angular-app"
  );
  const distDir = path.join(appDir, "dist", "browser");
  fs.mkdirSync(distDir, { recursive: true });
  fs.cpSync(path.join(appDir, "public"), distDir, { recursive: true });
  writeFile(distDir, "main.js", "globalThis.__DOCAF_TEST_MAIN__ = true;\n");
  writeFile(distDir, "styles.css", "body{}\n");
  writeFile(
    distDir,
    "index.html",
    '<!doctype html><html><head><base href="/"><link rel="modulepreload" href="chunk.js"><script src="main.js" type="module"></script></head><body><docs-root></docs-root></body></html>'
  );

  (target as unknown as PrivateRun).run = async () => undefined;
  await target.build(fixture.context);
}

function publishedSnapshotScript(outputDirectory: string): string {
  return fs.readFileSync(
    path.join(outputDirectory, "assets", "docs", "snapshot.js"),
    "utf8"
  );
}

function publishedStorybookIframeUrls(outputDirectory: string): string[] {
  const sandbox: Record<string, unknown> = {};
  vm.runInNewContext(publishedSnapshotScript(outputDirectory), sandbox);
  const snapshot = sandbox.__DOCAF_DOCS_SNAPSHOT__ as DocsSnapshotV1;
  const previews = snapshot.tables.componentPreviews.filter(
    (candidate) => candidate.kind === "storybook"
  );
  if (!previews.length || previews.some((preview) => !preview.iframeUrl)) {
    throw new Error("published snapshot is missing storybook iframeUrls");
  }
  return previews.map((preview) => preview.iframeUrl as string);
}

function findFiles(directory: string, name: string): string[] {
  const matches: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) walk(target);
      else if (entry.name === name) matches.push(target);
    }
  };
  walk(directory);
  return matches;
}

afterAll(() => cleanupTempDirs());

describe("AngularDocsBuildTarget Storybook basePath catalog preservation", () => {
  it("publishes a relative 'stories' catalog and points previews at it", async () => {
    const fixture = project(
      "docaf-target-sb-relative-",
      storybookSnapshot(),
      { baseHref: "/", storybookBasePath: "stories" }
    );
    const target = targetFor();

    await buildFixture(target, fixture);

    const output = fixture.context.outputDirectory;
    expect(fs.existsSync(path.join(output, "stories", "iframe.html"))).toBe(
      true
    );
    expect(fs.existsSync(path.join(output, "storybook", "iframe.html"))).toBe(
      false
    );
    const iframeUrls = publishedStorybookIframeUrls(output);
    expect(iframeUrls).toHaveLength(2);
    for (const iframeUrl of iframeUrls) {
      expect(iframeUrl.startsWith("stories/iframe.html?")).toBe(true);
    }
    const published = publishedSnapshotScript(output);
    expect(published).toContain(
      "stories/iframe.html?id=widget--primary&viewMode=story"
    );
    expect(published).toContain(
      "stories/iframe.html?id=widget--secondary&viewMode=story"
    );
  });

  it("publishes a rooted '/stories' catalog and keeps the rooted iframe prefix", async () => {
    const fixture = project(
      "docaf-target-sb-rooted-",
      storybookSnapshot(),
      { baseHref: "/", storybookBasePath: "/stories" }
    );
    const target = targetFor();

    await buildFixture(target, fixture);

    const output = fixture.context.outputDirectory;
    expect(fs.existsSync(path.join(output, "stories", "iframe.html"))).toBe(
      true
    );
    const iframeUrls = publishedStorybookIframeUrls(output);
    expect(iframeUrls).toHaveLength(2);
    for (const iframeUrl of iframeUrls) {
      expect(iframeUrl.startsWith("/stories/iframe.html?")).toBe(true);
    }
  });

  it("does not copy a local catalog for a remote https basePath", async () => {
    const fixture = project(
      "docaf-target-sb-remote-",
      storybookSnapshot(),
      { baseHref: "/", storybookBasePath: "https://example.test/sb" }
    );
    const target = targetFor();

    await buildFixture(target, fixture);

    const output = fixture.context.outputDirectory;
    expect(findFiles(output, "iframe.html")).toEqual([]);
    expect(fs.existsSync(path.join(output, "storybook"))).toBe(false);
    const iframeUrls = publishedStorybookIframeUrls(output);
    expect(iframeUrls).toHaveLength(2);
    for (const iframeUrl of iframeUrls) {
      expect(
        iframeUrl.startsWith("https://example.test/sb/iframe.html")
      ).toBe(true);
    }
  });

  it("keeps the default 'storybook' catalog when no basePath is configured", async () => {
    const fixture = project(
      "docaf-target-sb-default-",
      storybookSnapshot(),
      { baseHref: "/" }
    );
    const target = targetFor();

    await buildFixture(target, fixture);

    const output = fixture.context.outputDirectory;
    expect(fs.existsSync(path.join(output, "storybook", "iframe.html"))).toBe(
      true
    );
    const iframeUrls = publishedStorybookIframeUrls(output);
    expect(iframeUrls).toHaveLength(2);
    for (const iframeUrl of iframeUrls) {
      expect(iframeUrl.startsWith("/storybook/iframe.html?")).toBe(true);
    }
  });

  it("clamps a traversal basePath inside the output directory", async () => {
    const fixture = project(
      "docaf-target-sb-traversal-",
      storybookSnapshot(),
      { baseHref: "/", storybookBasePath: "../escape" }
    );
    const target = targetFor();

    await buildFixture(target, fixture);

    const output = fixture.context.outputDirectory;
    expect(fs.existsSync(path.join(output, "escape", "iframe.html"))).toBe(
      true
    );
    expect(fs.existsSync(path.join(fixture.root, "escape", "iframe.html"))).toBe(
      false
    );
    const iframeUrls = publishedStorybookIframeUrls(output);
    expect(iframeUrls).toHaveLength(2);
    for (const iframeUrl of iframeUrls) {
      expect(iframeUrl.startsWith("escape/iframe.html?")).toBe(true);
      expect(path.resolve(output, iframeUrl.split("/iframe.html")[0])).toBe(
        path.resolve(output, "escape")
      );
    }
  });
});
