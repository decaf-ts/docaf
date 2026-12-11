import {
  configFingerprint,
  resolveDocsConfig,
} from "../../src/cli/config";
import type { DocsCliOptions } from "../../src/cli/types";
import {
  cleanupTempDirs,
  makeTempDir,
  writeFile,
} from "../support/harness";

const TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      experimentalDecorators: true,
    },
    include: ["src/**/*.ts"],
  },
  null,
  2
);

function project(prefix: string): string {
  const root = makeTempDir(prefix);
  writeFile(root, "tsconfig.json", TSCONFIG);
  writeFile(
    root,
    "package.json",
    JSON.stringify({ name: "fixture-package", version: "2.3.4" })
  );
  return root;
}

function codesOf(error: unknown): string[] {
  return (
    (error as { diagnostics?: { code: string }[] }).diagnostics ?? []
  ).map((entry) => entry.code);
}

function failureOf(action: () => unknown): {
  name?: string;
  codes: string[];
} {
  try {
    action();
    throw new Error("expected resolveDocsConfig to fail");
  } catch (error) {
    return { name: (error as Error).name, codes: codesOf(error) };
  }
}

afterAll(() => cleanupTempDirs());

describe("resolveDocsConfig storybook and customization", () => {
  it("exposes empty storybook and customization defaults", () => {
    const root = project("docaf-config-sb-defaults-");

    const config = resolveDocsConfig({ cwd: root });

    expect(config.storybook).toEqual({ url: undefined, origins: [] });
    expect(config.customization).toEqual({
      logo: undefined,
      title: undefined,
      navLinks: [],
      trackingCode: undefined,
      staticFiles: [],
      css: [],
    });
  });

  it("resolves https Storybook settings, normalizing origins and adding the base", () => {
    const root = project("docaf-config-sb-valid-");

    const config = resolveDocsConfig({
      cwd: root,
      storybookUrl: "https://stories.example.test/",
      storybookAllow: [
        "https://other.example.test/base/path?x=1",
        "https://other.example.test/second",
      ],
    });

    expect(config.storybook).toEqual({
      url: "https://stories.example.test",
      origins: ["https://other.example.test", "https://stories.example.test"],
    });
  });

  it("parses customization options and sorts navigation links by label", () => {
    const root = project("docaf-config-custom-valid-");

    const config = resolveDocsConfig({
      cwd: root,
      logo: "./public/logo.png",
      title: "Acme Docs",
      navLinks: ["Guides=/guides", "API=https://api.example.test"],
      trackingCode: "<script>track()</script>",
      staticFiles: ["./public/robots.txt", "./public/favicon.ico"],
    });

    expect(config.customization).toEqual({
      logo: "./public/logo.png",
      title: "Acme Docs",
      navLinks: [
        { label: "API", url: "https://api.example.test" },
        { label: "Guides", url: "/guides" },
      ],
      trackingCode: "<script>track()</script>",
      staticFiles: ["./public/robots.txt", "./public/favicon.ico"],
      css: [],
    });
  });

  it("includes storybook and customization in the config fingerprint", () => {
    const root = project("docaf-config-sb-fingerprint-");
    const base = resolveDocsConfig({ cwd: root });
    const storybook = resolveDocsConfig({
      cwd: root,
      storybookUrl: "https://stories.example.test",
    });
    const customization = resolveDocsConfig({ cwd: root, title: "Acme Docs" });
    const same = resolveDocsConfig({
      cwd: root,
      storybookUrl: "https://stories.example.test",
    });

    expect(configFingerprint(storybook)).not.toBe(configFingerprint(base));
    expect(configFingerprint(customization)).not.toBe(
      configFingerprint(base)
    );
    expect(configFingerprint(same)).toBe(configFingerprint(storybook));
  });
});

describe("resolveDocsConfig storybook id map", () => {
  it("auto-detects .storybook/story-id-map.json with a nested map", () => {
    const root = project("docaf-config-sb-idmap-");
    const mapPath = writeFile(
      root,
      ".storybook/story-id-map.json",
      JSON.stringify({
        storyCount: 1,
        map: {
          "widget.stories.ts#Primary": {
            id: "components-widget--primary",
            title: "Components/Widget",
            name: "Primary",
          },
        },
      })
    );

    const config = resolveDocsConfig({ cwd: root });

    expect(config.storybook.idMapPath).toBe(mapPath);
    expect(config.storybook.idMap).toEqual({
      "widget.stories.ts#Primary": "components-widget--primary",
    });
  });

  it("auto-detects a flat id map", () => {
    const root = project("docaf-config-sb-idmap-flat-");
    writeFile(
      root,
      ".storybook/story-id-map.json",
      JSON.stringify({
        "widget.stories.ts#Primary": "components-widget--primary",
      })
    );

    const config = resolveDocsConfig({ cwd: root });

    expect(config.storybook.idMap).toEqual({
      "widget.stories.ts#Primary": "components-widget--primary",
    });
  });

  it("omits idMap and idMapPath when no map file exists", () => {
    const root = project("docaf-config-sb-idmap-absent-");

    const config = resolveDocsConfig({ cwd: root });

    expect(config.storybook).toEqual({ url: undefined, origins: [] });
    expect(config.storybook.idMap).toBeUndefined();
    expect(config.storybook.idMapPath).toBeUndefined();
  });

  it("reads an explicitly configured map path", () => {
    const root = project("docaf-config-sb-idmap-explicit-");
    const mapPath = writeFile(
      root,
      "config/story-ids.json",
      JSON.stringify({ "widget.stories.ts#Primary": "components-widget--primary" })
    );

    const config = resolveDocsConfig({
      cwd: root,
      storybookIdMap: "./config/story-ids.json",
    });

    expect(config.storybook.idMapPath).toBe(mapPath);
    expect(config.storybook.idMap).toEqual({
      "widget.stories.ts#Primary": "components-widget--primary",
    });
  });

  it("ignores map entries without a usable id", () => {
    const root = project("docaf-config-sb-idmap-empty-");
    writeFile(
      root,
      ".storybook/story-id-map.json",
      JSON.stringify({
        "widget.stories.ts#Primary": { id: "   " },
        "widget.stories.ts#Secondary": { title: "Components/Widget" },
      })
    );

    const config = resolveDocsConfig({ cwd: root });

    expect(config.storybook.idMap).toEqual({});
  });

  it("rejects an explicit map path that does not exist", () => {
    const root = project("docaf-config-sb-idmap-missing-");

    const failure = failureOf(() =>
      resolveDocsConfig({ cwd: root, storybookIdMap: "./missing-id-map.json" })
    );

    expect(failure.name).toBe("DocsBuildError");
    expect(failure.codes).toContain("DOCAF_CONFIG_STORYBOOK");
  });

  it("rejects an explicit map file with invalid JSON", () => {
    const root = project("docaf-config-sb-idmap-bad-json-");
    writeFile(root, "story-ids.json", "{ not valid json");

    const failure = failureOf(() =>
      resolveDocsConfig({ cwd: root, storybookIdMap: "./story-ids.json" })
    );

    expect(failure.name).toBe("DocsBuildError");
    expect(failure.codes).toContain("DOCAF_CONFIG_STORYBOOK");
  });
});

describe("resolveDocsConfig storybook and customization failures", () => {
  it.each([
    [
      "a non-https Storybook URL",
      { storybookUrl: "http://stories.example.test" },
      "DOCAF_CONFIG_STORYBOOK",
    ],
    [
      "an invalid Storybook URL",
      { storybookUrl: "not a url" },
      "DOCAF_CONFIG_STORYBOOK",
    ],
    [
      "a non-https allowed origin",
      { storybookAllow: ["http://stories.example.test"] },
      "DOCAF_CONFIG_STORYBOOK",
    ],
    [
      "an invalid allowed origin",
      { storybookAllow: ["not a url"] },
      "DOCAF_CONFIG_STORYBOOK",
    ],
  ])("rejects %s", (_label, options, code) => {
    const root = project("docaf-config-sb-invalid-");

    const failure = failureOf(() =>
      resolveDocsConfig({ cwd: root, ...(options as DocsCliOptions) })
    );

    expect(failure.name).toBe("DocsBuildError");
    expect(failure.codes).toContain(code);
  });

  it.each([
    ["a nav link without a separator", { navLinks: ["guides"] }],
    ["a nav link with an empty label", { navLinks: ["=/guides"] }],
    ["a nav link with an empty url", { navLinks: ["Guides="] }],
    ["an empty logo", { logo: "   " }],
    ["an empty title", { title: "   " }],
    ["a missing css file", { css: ["./missing-theme.css"] }],
    ["a non-https css URL", { css: ["http://example.test/theme.css"] }],
  ])("rejects %s", (_label, options) => {
    const root = project("docaf-config-custom-invalid-");

    const failure = failureOf(() =>
      resolveDocsConfig({ cwd: root, ...(options as DocsCliOptions) })
    );

    expect(failure.name).toBe("DocsBuildError");
    expect(failure.codes).toContain("DOCAF_CONFIG_CUSTOMIZATION");
  });
});
