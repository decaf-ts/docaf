import fs from "node:fs";
import path from "node:path";

/**
 * @description Fallback used when neither the project nor a decaf package has slogans.
 * @summary Matches the decaf CLI's fallback slogan.
 * @const DEFAULT_DECAF_SLOGAN
 * @category Build
 */
export const DEFAULT_DECAF_SLOGAN = "Decaf: strongly brewed TypeScript.";

function readSlogans(file: string): string[] {
  try {
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return [];
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => {
        if (typeof entry === "string") return entry.trim();
        if (entry && typeof entry === "object") {
          const candidate = entry as { Slogan?: unknown; slogan?: unknown };
          const value = candidate.Slogan ?? candidate.slogan;
          return typeof value === "string" ? value.trim() : "";
        }
        return "";
      })
      .filter((value) => value.length > 0);
  } catch {
    return [];
  }
}

/**
 * @description Collects slogans for a documented project.
 * @summary Reads `<project>/workdocs/assets/slogans.json` first. When the
 * project has no slogans, every `node_modules/@decaf-ts/<package>/workdocs/assets/slogans.json`
 * file is read and combined, matching the decaf CLI's fallback behavior. Returns
 * an empty array when nothing is found, so callers can use
 * {@link DEFAULT_DECAF_SLOGAN}.
 * @param {string} projectRoot - Directory of the documented project.
 * @returns {string[]} the available slogans, local first.
 * @function collectProjectSlogans
 * @category Build
 */
export function collectProjectSlogans(projectRoot: string): string[] {
  const root = path.resolve(projectRoot);
  const local = readSlogans(
    path.join(root, "workdocs", "assets", "slogans.json")
  );
  if (local.length) return local;

  const scope = path.join(root, "node_modules", "@decaf-ts");
  if (!fs.existsSync(scope)) return [];
  const combined: string[] = [];
  const entries = fs
    .readdirSync(scope, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    combined.push(
      ...readSlogans(
        path.join(scope, entry.name, "workdocs", "assets", "slogans.json")
      )
    );
  }
  return combined;
}

/**
 * @description Picks a random slogan for the documentation footer.
 * @summary Uses {@link collectProjectSlogans}; when no project or decaf
 * package slogan exists, returns {@link DEFAULT_DECAF_SLOGAN}. The random
 * function is injectable for deterministic tests.
 * @param {string} projectRoot - Directory of the documented project.
 * @param {() => number} [random] - random source in the `[0, 1)` range.
 * @returns {string} the selected slogan.
 * @function chooseSlogan
 * @category Build
 */
export function chooseSlogan(
  projectRoot: string,
  random: () => number = Math.random
): string {
  const slogans = collectProjectSlogans(projectRoot);
  if (!slogans.length) return DEFAULT_DECAF_SLOGAN;
  const index = Math.min(
    slogans.length - 1,
    Math.max(0, Math.floor(random() * slogans.length))
  );
  return slogans[index];
}
