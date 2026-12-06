import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const localRequire = createRequire(__filename);
const compat = localRequire("../../jsdoc/publish.js") as {
  translateJsdocConfig: (input: Record<string, unknown>) => string[];
  regexToGlobs: (pattern: string) => string[];
  publish: (data: unknown, opts: Record<string, unknown>) => void;
};

function values(args: string[], flag: string): string[] {
  const result: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== flag) continue;
    for (let cursor = index + 1; cursor < args.length; cursor += 1) {
      if (args[cursor].startsWith("--")) break;
      result.push(args[cursor]);
    }
  }
  return result;
}

const CWD = path.resolve(__dirname, "..", "..");

const CONF = {
  source: {
    include: ["./src"],
    exclude: ["cli.(ts|js)"],
    includePattern: "\\.(ts|tsx)$",
  },
  opts: {
    destination: "./docs-compat/",
    tutorials: "workdocs/tutorials",
  },
  templates: {
    "better-docs": {
      name: "@decaf-ts/core Documentation",
      title: "@decaf-ts/core docs",
      hideGenerator: true,
      navLinks: [
        {
          label: "Test Results",
          href: "workdocs/reports/html/test-report.html",
        },
      ],
      css: "./workdocs/assets/custom.css",
      trackingCode: "<script>window.__docs = true;</script>",
      staticFiles: ["workdocs/assets"],
    },
    default: {
      staticFiles: ["workdocs/extra"],
    },
  },
};

const ARGS = compat.translateJsdocConfig({
  conf: CONF,
  opts: { destination: "./docs-compat/" },
  cwd: CWD,
});

describe("JSDoc template compatibility shim", () => {
  it("builds a docaf build command from the jsdoc config", () => {
    expect(ARGS[0]).toBe("build");
    expect(values(ARGS, "--tsconfig")).toEqual(["./tsconfig.json"]);
    expect(values(ARGS, "--include")).toEqual([
      "src/**/*.ts",
      "src/**/*.tsx",
    ]);
    expect(values(ARGS, "--output")).toEqual(["./docs-compat/"]);
  });

  it("maps BetterDocs templates to docaf customization flags", () => {
    expect(values(ARGS, "--project-name")).toEqual([
      "@decaf-ts/core Documentation",
    ]);
    expect(values(ARGS, "--title")).toEqual(["@decaf-ts/core docs"]);
    expect(values(ARGS, "--nav-link")).toEqual([
      "Test Results=workdocs/reports/html/test-report.html",
    ]);
    expect(values(ARGS, "--tutorials")).toEqual(["workdocs/tutorials"]);
    expect(values(ARGS, "--css")).toEqual(["./workdocs/assets/custom.css"]);
    expect(values(ARGS, "--tracking-code")).toEqual([
      "<script>window.__docs = true;</script>",
    ]);
    expect(values(ARGS, "--static-files")).toEqual([
      "workdocs/assets",
      "workdocs/extra",
    ]);
  });

  it("maps jsdoc source excludes and keeps docaf defaults", () => {
    const excludes = values(ARGS, "--exclude");
    expect(excludes).toEqual(
      expect.arrayContaining([
        "**/*.spec.ts",
        "**/*.test.ts",
        "**/*.d.ts",
        "**/cli.ts",
        "**/cli.js",
      ])
    );
  });

  it("converts common jsdoc regex-style excludes to globs", () => {
    expect(compat.regexToGlobs("cli.(ts|js)")).toEqual([
      "**/cli.ts",
      "**/cli.js",
    ]);
    expect(compat.regexToGlobs(".*\\.spec\\.ts")).toEqual([
      "**/*.spec.ts",
    ]);
    expect(compat.regexToGlobs("^src/legacy/")).toEqual(["src/legacy/**"]);
  });

  it("exports publish from the CommonJS template entry for -t", () => {
    const template = localRequire("../../jsdoc/publish.js") as {
      publish: unknown;
    };
    expect(typeof template.publish).toBe("function");
  });

  it("resolves a jsdoc config and runs the shim in dry-run mode", () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "docaf-jsdoc-"));
    const previousCwd = process.cwd();
    const previousDryRun = process.env.DOCAF_JSDOC_DRY_RUN;
    const writes: string[] = [];
    const spy = jest
      .spyOn(process.stdout, "write")
      .mockImplementation(((chunk: unknown) => {
        writes.push(String(chunk));
        return true;
      }) as typeof process.stdout.write);

    try {
      fs.mkdirSync(path.join(temp, "src"), { recursive: true });
      fs.writeFileSync(path.join(temp, "tsconfig.json"), "{}");
      fs.writeFileSync(
        path.join(temp, "jsdoc.json"),
        JSON.stringify({
          source: { include: ["./src"], includePattern: "\\.(ts)$" },
          opts: { destination: "./docs-dry-run" },
          templates: { "better-docs": { name: "Compat Project" } },
        })
      );
      process.chdir(temp);
      process.env.DOCAF_JSDOC_DRY_RUN = "1";

      compat.publish({}, { configure: "./jsdoc.json" });

      const command = writes.join("");
      expect(command).toContain('"build"');
      expect(command).toContain('"--project-name"');
      expect(command).toContain('"Compat Project"');
      expect(command).toContain('"--include"');
      expect(command).toContain('"src/**/*.ts"');
    } finally {
      spy.mockRestore();
      process.chdir(previousCwd);
      if (previousDryRun === undefined) delete process.env.DOCAF_JSDOC_DRY_RUN;
      else process.env.DOCAF_JSDOC_DRY_RUN = previousDryRun;
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
});
