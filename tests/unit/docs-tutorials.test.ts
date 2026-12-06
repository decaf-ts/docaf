import { resolveTutorialDefinitions } from "../../src/cli/tutorials";
import { cleanupTempDirs, makeTempDir, writeFile } from "../support/harness";

afterAll(() => cleanupTempDirs());

describe("resolveTutorialDefinitions", () => {
  it("reads Markdown tutorials recursively and parses front matter", () => {
    const root = makeTempDir("docaf-tutorials-md-");
    writeFile(
      root,
      "tutorials/getting-started.md",
      "---\ntitle: Getting started\norder: 2\nparent: guides\n---\n# Ignored heading\n\nInstall docaf."
    );
    writeFile(
      root,
      "tutorials/advanced/publishing.md",
      "# Publishing\n\nPublish the docs site."
    );

    const tutorials = resolveTutorialDefinitions("tutorials", root);

    expect(tutorials).toHaveLength(2);
    const gettingStarted = tutorials.find(
      (tutorial) => tutorial.name === "getting-started"
    )!;
    expect(gettingStarted).toMatchObject({
      title: "Getting started",
      description: "Install docaf.",
      parentName: "guides",
      order: 2,
      sourceFile: "tutorials/getting-started.md",
    });
    const publishing = tutorials.find(
      (tutorial) => tutorial.name === "publishing"
    )!;
    expect(publishing).toMatchObject({
      title: "Publishing",
      description: "Publish the docs site.",
      sourceFile: "tutorials/advanced/publishing.md",
    });
  });

  it("reads JSON tutorial arrays and tutorial objects", () => {
    const root = makeTempDir("docaf-tutorials-json-");
    writeFile(
      root,
      "tutorials/guides.json",
      JSON.stringify({
        tutorials: [
          { name: "install", title: "Install", content: "# Install" },
          { name: "usage", title: "Usage", content: "# Usage", order: 5 },
        ],
      })
    );

    const tutorials = resolveTutorialDefinitions("tutorials", root);

    expect(tutorials.map((tutorial) => tutorial.name)).toEqual([
      "install",
      "usage",
    ]);
    expect(tutorials[1]).toMatchObject({
      title: "Usage",
      order: 5,
      sourceFile: "tutorials/guides.json",
    });
  });

  it("rejects missing paths and duplicate tutorial names", () => {
    const root = makeTempDir("docaf-tutorials-errors-");
    expect(() =>
      resolveTutorialDefinitions("missing", root)
    ).toThrow(/does not exist/);

    writeFile(root, "tutorials/one.md", "# One");
    writeFile(
      root,
      "tutorials/two.json",
      JSON.stringify({ name: "one", title: "Duplicate" })
    );
    expect(() => resolveTutorialDefinitions("tutorials", root)).toThrow(
      /Duplicate tutorial name "one"/
    );
  });

  it("returns an empty list when no tutorials are configured", () => {
    expect(resolveTutorialDefinitions(undefined, process.cwd())).toEqual([]);
    expect(resolveTutorialDefinitions([], process.cwd())).toEqual([]);
  });
});
