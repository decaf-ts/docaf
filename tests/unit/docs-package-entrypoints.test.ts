import fs from "node:fs";
import path from "node:path";
import { createBuildCommand } from "../../src/cli/command";
import { REPO_ROOT } from "../support/harness";

function read(relative: string): string {
  return fs.readFileSync(path.join(REPO_ROOT, relative), "utf8");
}

describe("package entry points and self-hosting", () => {
  const pkg = JSON.parse(read("package.json"));

  it("exposes the direct docaf binary", () => {
    expect(pkg.bin).toEqual({ docaf: "./bin/docaf.mjs" });
    expect(pkg.files).toContain("bin/docaf.mjs");
    const bin = read("bin/docaf.mjs");
    expect(bin.startsWith("#!/usr/bin/env node")).toBe(true);
    expect(bin).toContain("createDocsCommand");
  });

  it("exports the decaf cli-module entry point", () => {
    expect(pkg.exports["./cli-module"]).toMatchObject({
      import: { default: "./lib/esm/cli-module.js" },
      require: { default: "./lib/cjs/cli-module.cjs" },
    });
    expect(read("src/cli-module.ts")).toContain("createDocsCommand");
  });

  it("builds this repository's docs with docaf itself", () => {
    expect(pkg.scripts.docs).toContain("bin/docaf.mjs");
    expect(pkg.scripts["docs:decaf"]).toContain("decaf docs build");
  });

  it("ships a self-contained Docker docs target", () => {
    const dockerfile = read("Dockerfile");
    expect(dockerfile).toContain("FROM builder AS docs");
    expect(dockerfile).toContain("FROM nginx:1.27-alpine AS docs-site");
    expect(dockerfile).toContain("node ./bin/docaf.mjs build");
  });

  it("documents every CLI option in the reference guides", () => {
    const options = createBuildCommand()
      .options.map((option) => option.long)
      .filter((option): option is string => Boolean(option));
    const cli = read("CLI.md");
    const extras = read("workdocs/6b-DocafExtras.md");

    for (const option of options) {
      expect(cli).toContain(`\`${option}`);
      expect(extras).toContain(`\`${option}`);
    }
  });
});
