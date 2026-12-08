import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

import {
  publish,
  regexToGlobs,
  translateJsdocConfig,
  type JsdocConfig,
  type TranslateInput,
} from "../../src/jsdoc";

const localRequire = createRequire(__filename);

const CWD = path.resolve(__dirname, "..", "..");
const ARTIFACT = path.join(CWD, "lib", "cjs", "jsdoc", "index.cjs");
const LOADER = path.join(CWD, "jsdoc", "publish.js");

interface LoaderModule {
  publish: (data: unknown, opts?: Record<string, unknown>) => void;
  translateJsdocConfig: (input: TranslateInput) => string[];
  regexToGlobs: (pattern: string) => string[];
  setPackageRoot: (root: string) => void;
  resolveDocafBin: () => string;
}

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

const CONF: JsdocConfig = {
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

const ARGS = translateJsdocConfig({
  conf: CONF,
  opts: { destination: "./docs-compat/" },
  cwd: CWD,
});

describe("JSDoc template compatibility shim (src/jsdoc)", () => {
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
    expect(regexToGlobs("cli.(ts|js)")).toEqual(["**/cli.ts", "**/cli.js"]);
    expect(regexToGlobs(".*\\.spec\\.ts")).toEqual(["**/*.spec.ts"]);
    expect(regexToGlobs("^src/legacy/")).toEqual(["src/legacy/**"]);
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

      publish({}, { configure: "./jsdoc.json" });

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

describe("CommonJS -t loader (jsdoc/publish.js)", () => {
  let artifactReady = false;

  beforeAll(() => {
    artifactReady = ensureArtifact();
  }, 600000);

  function ensureArtifact(): boolean {
    if (fs.existsSync(ARTIFACT)) return true;
    const build = spawnSync("npm", ["run", "build:lib"], {
      cwd: CWD,
      encoding: "utf8",
      env: process.env,
    });
    if (!fs.existsSync(ARTIFACT)) {
      throw new Error(
        `Compiled shim missing at ${ARTIFACT}. Run \`npm run build:lib\` in ${CWD} ` +
          `before the loader test. build:lib said:\n${build.stdout}\n${build.stderr}`
      );
    }
    return true;
  }

  function loadLoader(): LoaderModule {
    expect(artifactReady).toBe(true);
    return localRequire(LOADER) as LoaderModule;
  }

  it("re-exports the compiled lib/cjs/jsdoc artifact, not a second implementation", () => {
    const loader = loadLoader();
    const compiled = localRequire(ARTIFACT) as LoaderModule;

    expect(typeof loader.publish).toBe("function");
    expect(typeof loader.translateJsdocConfig).toBe("function");
    expect(typeof loader.setPackageRoot).toBe("function");
    expect(loader).toBe(compiled);
    expect(loader.publish).toBe(compiled.publish);
    expect(loader.translateJsdocConfig).toBe(compiled.translateJsdocConfig);
  });

  it("keeps the compiled artifact behavior in sync with src/jsdoc", () => {
    const loader = loadLoader();
    const input: TranslateInput = {
      conf: CONF,
      opts: { destination: "./docs-compat/" },
      cwd: CWD,
    };

    expect(loader.regexToGlobs("cli.(ts|js)")).toEqual(
      regexToGlobs("cli.(ts|js)")
    );
    expect(loader.translateJsdocConfig(input)).toEqual(
      translateJsdocConfig(input)
    );
  });

  it("throws a clear `npm run build` instruction when the artifact is absent", () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "docaf-loader-missing-"));
    const loaderDir = path.join(temp, "jsdoc");
    const loaderCopy = path.join(loaderDir, "publish.js");
    fs.mkdirSync(loaderDir, { recursive: true });
    fs.copyFileSync(LOADER, loaderCopy);

    try {
      expect(() => localRequire(loaderCopy)).toThrow(
        /compiled shim not found[\s\S]*npm run build/i
      );
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("anchors the package root so bin/docaf.mjs resolves from another cwd", () => {
    const loader = loadLoader();
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "docaf-loader-root-"));
    const previousCwd = process.cwd();

    try {
      process.chdir(temp);
      expect(loader.resolveDocafBin()).toBe(
        path.join(CWD, "bin", "docaf.mjs")
      );
    } finally {
      process.chdir(previousCwd);
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
});
