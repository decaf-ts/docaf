import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { REPO_ROOT } from "../support/harness";

const BASELINE_DIR = path.join(REPO_ROOT, "tests/fixtures/docs-baseline");
const DOM_DIR = path.join(BASELINE_DIR, "dom");
const ARTIFACTS = [
  "snapshot.json",
  "dom/served-class.html",
  "dom/file-class.html",
  "baseline.json",
].map((relative) => path.join(BASELINE_DIR, relative));

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function mtimes(): Record<string, number> {
  return Object.fromEntries(
    ARTIFACTS.map((file) => [file, fs.statSync(file).mtimeMs])
  );
}

describe("D0 zero-plugin DOM baseline", () => {
  it("has a built lib/esm for the baseline generator to load", () => {
    const built = fs.existsSync(
      path.join(REPO_ROOT, "lib/esm/database/index.js")
    );
    if (!built) {
      throw new Error(
        "lib/esm is missing; run `npm run build` before the baseline check"
      );
    }
    expect(built).toBe(true);
  });

  it(
    "`generate.mjs --check` matches every committed D0 artifact",
    () => {
      const before = mtimes();

      const result = spawnSync(
        process.execPath,
        ["scripts/baseline/generate.mjs", "--check"],
        {
          cwd: REPO_ROOT,
          encoding: "utf8",
          timeout: 600_000,
        }
      );

      expect(result.error).toBeUndefined();
      expect(result.stderr ?? "").not.toMatch(/artifact\(s\) differ/);
      expect(result.stdout ?? "").toContain(
        "baseline check: OK (4 artifacts match)"
      );
      expect(result.status).toBe(0);

      expect(mtimes()).toEqual(before);
    },
    600_000
  );

  it("keeps the served and file:// captures byte-identical", () => {
    const served = fs.readFileSync(path.join(DOM_DIR, "served-class.html"), "utf8");
    const file = fs.readFileSync(path.join(DOM_DIR, "file-class.html"), "utf8");
    expect(served).toBe(file);

    const metadata = readJson<{
      dom: { served: { sha256: string }; file: { sha256: string } };
    }>(path.join(BASELINE_DIR, "baseline.json"));
    expect(metadata.dom.served.sha256).toBe(metadata.dom.file.sha256);
  });

  it("pins the frozen docs-plugin-v1 vocabulary", () => {
    const vocabulary = readJson<{
      id: string;
      version: string;
      defaultPanelPluginId: string;
    }>(path.join(BASELINE_DIR, "docs-plugin-v1.json"));

    expect(vocabulary.id).toBe("docs-plugin-v1");
    expect(vocabulary.version).toBe("1.0.0");
    expect(vocabulary.defaultPanelPluginId).toBe("@decaf-ts/docaf");

    const metadata = readJson<{ docsPluginVersion: string }>(
      path.join(BASELINE_DIR, "baseline.json")
    );
    expect(metadata.docsPluginVersion).toBe(vocabulary.id);
  });
});
