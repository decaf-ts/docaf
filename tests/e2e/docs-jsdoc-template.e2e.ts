import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const JSDOC_BIN = path.join(ROOT, "node_modules", "jsdoc", "jsdoc.js");
const DOCAF_BIN = path.join(ROOT, "bin", "docaf.mjs");
const TEMPLATE_DIR = path.join(ROOT, "jsdoc");
const ARTIFACT = path.join(ROOT, "lib", "cjs", "jsdoc", "index.cjs");
const INTERMEDIATE = ".docaf-angular-app";
const VOLATILE_KEYS = new Set([
  "generatedAt",
  "builtAt",
  "updatedAt",
  "timestamp",
  "durationMs",
]);

const TSCONFIG = JSON.stringify(
  {
    compilerOptions: {
      target: "ES2022",
      module: "ESNext",
      moduleResolution: "Bundler",
      strict: true,
      skipLibCheck: true,
    },
    include: ["src/**/*.ts"],
  },
  null,
  2
);

// A `.ts` file that stays inside the JavaScript grammar JSDoc 4 can parse:
// JSDoc still scans it, while TypeScript happily compiles the same source.
const SOURCE = `/**
 * Adds two numbers.
 * @param {number} a first addend
 * @param {number} b second addend
 * @returns {number} the sum
 */
export function add(a, b) {
  return a + b;
}

/**
 * A friendly greeter.
 */
export class Greeter {
  /**
   * Returns a greeting.
   * @returns {string} the greeting
   */
  greet() {
    return "hi";
  }
}
`;

interface CaseResult {
  name: string;
  ok: boolean;
  evidence?: string;
  error?: string;
}

interface CliResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runNode(args: string[], cwd: string): CliResult {
  const result = spawnSync(process.execPath, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env },
  });
  if (result.error) throw result.error;
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function tail(result: CliResult, lines = 12): string {
  return [result.stdout, result.stderr]
    .join("\n")
    .trim()
    .split("\n")
    .slice(-lines)
    .join("\n");
}

function assertOk(result: CliResult, label: string): void {
  assert.equal(
    result.status,
    0,
    `${label} exited ${result.status}\n${tail(result, 30)}`
  );
}

function writeFixture(root: string): void {
  fs.mkdirSync(path.join(root, "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "tsconfig.json"), TSCONFIG);
  fs.writeFileSync(path.join(root, "src", "index.ts"), SOURCE);
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ name: "jsdoc-fixture", version: "1.0.0", private: true })
  );
  fs.writeFileSync(
    path.join(root, "jsdoc.json"),
    JSON.stringify(
      {
        source: { include: ["./src"], includePattern: "\\.(ts)$" },
        opts: { destination: "./site" },
        templates: { "better-docs": { name: "Fixture Docs" } },
      },
      null,
      2
    )
  );
}

function configVariant(root: string, name: string, mutate: (conf: any) => void): string {
  const conf = JSON.parse(
    fs.readFileSync(path.join(root, "jsdoc.json"), "utf8")
  );
  mutate(conf);
  const file = path.join(root, name);
  fs.writeFileSync(file, JSON.stringify(conf, null, 2));
  return file;
}

function walk(root: string, relative = ""): string[] {
  const directory = path.join(root, relative);
  const entries: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const child = path.join(relative, entry.name);
    if (child === INTERMEDIATE || child.startsWith(`${INTERMEDIATE}${path.sep}`)) {
      continue;
    }
    if (entry.isDirectory()) entries.push(...walk(root, child));
    else entries.push(child.split(path.sep).join("/"));
  }
  return entries;
}

function sha256(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function normalize(value: any): any {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    const copy: Record<string, any> = {};
    for (const key of Object.keys(value).sort()) {
      if (VOLATILE_KEYS.has(key)) continue;
      copy[key] = normalize(value[key]);
    }
    return copy;
  }
  return value;
}

function readSnapshot(root: string, directory: string): any {
  const file = path.join(root, directory, "snapshot.json");
  assert.ok(fs.existsSync(file), `missing snapshot at ${file}`);
  return normalize(JSON.parse(fs.readFileSync(file, "utf8")));
}

function compareSites(first: string, second: string): string {
  const firstFiles = walk(first).sort();
  const secondFiles = walk(second).sort();
  assert.deepEqual(secondFiles, firstFiles, "published file lists differ");
  for (const relative of firstFiles) {
    assert.equal(
      sha256(path.join(second, relative)),
      sha256(path.join(first, relative)),
      `published file differs: ${relative}`
    );
  }
  return `${firstFiles.length} published file(s) byte-identical`;
}

function nodeSupportsRequireEsm(): boolean {
  const [major, minor] = process.versions.node.split(".").map(Number);
  return major > 20 || (major === 20 && minor >= 19);
}

const cases: CaseResult[] = [];
let fixture = "";

function record(name: string, body: () => string | void): void {
  try {
    const evidence = body();
    cases.push({ name, ok: true, evidence: evidence ?? undefined });
    console.log(`PASS ${name}${evidence ? ` - ${evidence}` : ""}`);
  } catch (error) {
    const message = error instanceof Error ? error.stack ?? error.message : String(error);
    cases.push({ name, ok: false, error: message });
    console.error(`FAIL ${name}\n${message}`);
  }
}

function main(): void {
  assert.ok(
    fs.existsSync(ARTIFACT),
    `compiled shim missing at ${ARTIFACT}; run \`npm run build:lib\` first`
  );
  assert.ok(fs.existsSync(JSDOC_BIN), `jsdoc not installed at ${JSDOC_BIN}`);

  fixture = fs.mkdtempSync(path.join(os.tmpdir(), "docaf-jsdoc-e2e-"));
  writeFixture(fixture);

  record("jsdoc -t <docaf>/jsdoc builds the docaf site", () => {
    const run = runNode(
      [JSDOC_BIN, "-c", "./jsdoc.json", "-t", TEMPLATE_DIR],
      fixture
    );
    assertOk(run, "jsdoc");
    const index = path.join(fixture, "site", "index.html");
    assert.ok(fs.existsSync(index), `missing ${index}`);
    const snapshot = readSnapshot(fixture, ".decaf-docs");
    assert.ok(
      (snapshot.tables?.doclets ?? []).length > 0,
      "snapshot has no doclets"
    );
    return `exit 0, index.html + .decaf-docs/snapshot.json (${snapshot.tables.doclets.length} doclets)`;
  });

  record("direct `docaf build` produces the identical site and snapshot", () => {
    const direct = runNode(
      [
        DOCAF_BIN,
        "build",
        "--tsconfig",
        "./tsconfig.json",
        "--include",
        "src/**/*.ts",
        "--output",
        "./site-direct",
        "--project-name",
        "Fixture Docs",
        "--snapshot-dir",
        "./.decaf-docs-direct",
      ],
      fixture
    );
    assertOk(direct, "docaf build");
    const comparison = compareSites(
      path.join(fixture, "site"),
      path.join(fixture, "site-direct")
    );
    assert.deepEqual(
      readSnapshot(fixture, ".decaf-docs-direct"),
      readSnapshot(fixture, ".decaf-docs"),
      "snapshots differ"
    );
    return `${comparison}; snapshot identical`;
  });

  record("failing typescript.tsconfig exits non-zero", () => {
    const config = configVariant(
      fixture,
      "jsdoc-fail.json",
      (conf) => {
        conf.typescript = { tsconfig: "./missing/tsconfig.json" };
        conf.opts.destination = "./site-fail";
      }
    );
    const run = runNode(
      [JSDOC_BIN, "-c", config, "-t", TEMPLATE_DIR],
      fixture
    );
    assert.notEqual(run.status, 0, "expected a non-zero exit");
    assert.match(
      `${run.stdout}\n${run.stderr}`,
      /tsconfig/i,
      "expected the failure to mention the missing tsconfig"
    );
    return `exit ${run.status}, error names the missing tsconfig`;
  });

  record("package-root ESM alias (-t <docaf>) builds on Node >= 20.19", () => {
    if (!nodeSupportsRequireEsm()) {
      return `skipped: Node ${process.versions.node} < 20.19`;
    }
    const config = configVariant(
      fixture,
      "jsdoc-alias.json",
      (conf) => {
        conf.opts.destination = "./site-alias";
      }
    );
    const run = runNode([JSDOC_BIN, "-c", config, "-t", ROOT], fixture);
    assertOk(run, "jsdoc package-root alias");
    assert.ok(
      fs.existsSync(path.join(fixture, "site-alias", "index.html")),
      "missing site-alias/index.html"
    );
    return `exit 0 on Node ${process.versions.node}`;
  });
}

function cleanup(): void {
  if (fixture) fs.rmSync(fixture, { recursive: true, force: true });
}

try {
  main();
} finally {
  cleanup();
}

const failed = cases.filter((entry) => !entry.ok);
const resultsFile = path.join(ROOT, "tmp", "e2e-artifacts");
fs.mkdirSync(resultsFile, { recursive: true });
fs.writeFileSync(
  path.join(resultsFile, "jsdoc-template-results.json"),
  JSON.stringify({ node: process.versions.node, cases }, null, 2)
);

console.log(
  `\nJSDoc -t e2e: ${cases.length - failed.length}/${cases.length} passed on Node ${process.versions.node}`
);

if (failed.length) process.exitCode = 1;
