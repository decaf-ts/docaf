import fs from "node:fs";
import path from "node:path";
import { DocsBuildError } from "../generator/diagnostics";
import type { TutorialDefinition } from "../publisher/TutorialBuilder";

const TUTORIAL_EXTENSIONS = new Set([".md", ".markdown", ".json"]);

function tutorialError(message: string): DocsBuildError {
  return new DocsBuildError([
    {
      severity: "error",
      code: "DOCAF_CONFIG_TUTORIALS",
      message,
    },
  ]);
}

function asList(value: string | string[] | undefined): string[] {
  if (value === undefined) return [];
  const entries = Array.isArray(value) ? value : [value];
  return entries
    .flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function tutorialFiles(target: string): string[] {
  const stat = fs.statSync(target);
  if (stat.isFile()) {
    if (!TUTORIAL_EXTENSIONS.has(path.extname(target).toLowerCase())) {
      throw tutorialError(
        `Tutorial file "${target}" must use .md, .markdown, or .json.`
      );
    }
    return [target];
  }
  if (!stat.isDirectory()) return [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(target, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue;
    const child = path.join(target, entry.name);
    if (entry.isDirectory()) {
      files.push(...tutorialFiles(child));
    } else if (TUTORIAL_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      files.push(child);
    }
  }
  return files.sort((a, b) => a.localeCompare(b));
}

function frontMatter(source: string): {
  attributes: Record<string, string>;
  body: string;
} {
  const normalized = source.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { attributes: {}, body: normalized };
  }
  const end = normalized.indexOf("\n---", 4);
  if (end < 0) return { attributes: {}, body: normalized };
  const block = normalized.slice(4, end).split("\n");
  const attributes: Record<string, string> = {};
  for (const line of block) {
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    const value = line
      .slice(separator + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (key && value) attributes[key] = value;
  }
  return {
    attributes,
    body: normalized.slice(end + 5).replace(/^\n/, ""),
  };
}

function humanize(value: string): string {
  return value
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function firstHeading(body: string): string | undefined {
  const match = body.match(/^\s*#{1,6}\s+(.+)$/m);
  return match ? match[1].replace(/\s+#+\s*$/, "").trim() : undefined;
}

function firstParagraph(body: string): string | undefined {
  for (const block of body.split(/\n{2,}/)) {
    const trimmed = block.trim();
    if (!trimmed) continue;
    if (/^#{1,6}\s/.test(trimmed)) continue;
    if (/^```/.test(trimmed)) continue;
    return trimmed.replace(/\s+/g, " ").slice(0, 240);
  }
  return undefined;
}

function fromMarkdown(
  file: string,
  root: string,
  order: number
): TutorialDefinition {
  const { attributes, body } = frontMatter(fs.readFileSync(file, "utf8"));
  const stem = path.basename(file, path.extname(file));
  const name = attributes["name"] || stem;
  const relativeFile = path.relative(root, file).split(path.sep).join("/");
  const parsedOrder = Number(attributes["order"]);
  return {
    name,
    title: attributes["title"] || firstHeading(body) || humanize(name),
    description: attributes["description"] || firstParagraph(body),
    content: body,
    sourceFile: relativeFile,
    parentName: attributes["parent"] || attributes["parentName"],
    order: Number.isFinite(parsedOrder) ? parsedOrder : order,
  };
}

function asTutorialDefinition(
  value: unknown,
  fallbackName: string,
  relativeFile: string,
  order: number
): TutorialDefinition {
  const record =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : undefined;
  if (!record) {
    throw tutorialError(`Tutorial JSON entry in "${relativeFile}" must be an object.`);
  }
  const name = typeof record["name"] === "string" && record["name"].trim()
    ? record["name"].trim()
    : fallbackName;
  const parsedOrder = Number(record["order"]);
  return {
    name,
    title:
      typeof record["title"] === "string" ? record["title"] : humanize(name),
    description:
      typeof record["description"] === "string"
        ? record["description"]
        : undefined,
    content:
      typeof record["content"] === "string" ? record["content"] : undefined,
    sourceFile:
      typeof record["sourceFile"] === "string"
        ? record["sourceFile"]
        : relativeFile,
    parentName:
      typeof record["parentName"] === "string"
        ? record["parentName"]
        : typeof record["parent"] === "string"
          ? record["parent"]
          : undefined,
    order: Number.isFinite(parsedOrder) ? parsedOrder : order,
  };
}

function fromJson(
  file: string,
  root: string,
  order: number
): TutorialDefinition[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw tutorialError(
      `Cannot parse tutorial file "${file}": ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  const relativeFile = path.relative(root, file).split(path.sep).join("/");
  const fallbackName = path.basename(file, path.extname(file));
  const entries = Array.isArray(parsed)
    ? parsed
    : parsed &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { tutorials?: unknown }).tutorials)
      ? ((parsed as { tutorials: unknown[] }).tutorials)
      : [parsed];
  return entries.map((entry, index) =>
    asTutorialDefinition(entry, fallbackName, relativeFile, order + index)
  );
}

/**
 * @description Resolves `--tutorials` paths into declarative tutorial records.
 * @summary Accepts files or directories (recursively) and reads Markdown
 * (`.md`/`.markdown`) or JSON (`.json`) tutorials. Markdown tutorials support a
 * leading front-matter block with `name`, `title`, `description`, `parent`, and
 * `order` keys; otherwise the file stem is the name, the first heading is the
 * title, and the first paragraph is the description. JSON files may contain one
 * tutorial object, an array, or an object with a `tutorials` array. Duplicate
 * names and missing paths fail with `DOCAF_CONFIG_TUTORIALS`.
 * @param {string | string[]} [values] - CLI path(s) to tutorial files/directories.
 * @param {string} root - Project root used to resolve relative paths.
 * @returns {TutorialDefinition[]} the resolved tutorials in deterministic order.
 * @function resolveTutorialDefinitions
 * @category CLI
 */
export function resolveTutorialDefinitions(
  values: string | string[] | undefined,
  root: string
): TutorialDefinition[] {
  const targets = asList(values);
  if (!targets.length) return [];
  const files: string[] = [];
  for (const target of targets) {
    const resolved = path.resolve(root, target);
    if (!fs.existsSync(resolved)) {
      throw tutorialError(`Tutorial path "${target}" does not exist.`);
    }
    if (!fs.statSync(resolved).isDirectory() && !fs.statSync(resolved).isFile()) {
      throw tutorialError(`Tutorial path "${target}" is not a file or directory.`);
    }
    files.push(...tutorialFiles(resolved));
  }
  const uniqueFiles = [...new Set(files)];
  const tutorials: TutorialDefinition[] = [];
  let order = 0;
  for (const file of uniqueFiles) {
    const resolved = path.resolve(file);
    const relative = path.relative(path.resolve(root), resolved);
    if (relative.startsWith("..") || path.isAbsolute(relative)) {
      throw tutorialError(`Tutorial file "${file}" escapes the project root.`);
    }
    if (path.extname(resolved).toLowerCase() === ".json") {
      const definitions = fromJson(resolved, root, order);
      tutorials.push(...definitions);
      order += definitions.length;
    } else {
      tutorials.push(fromMarkdown(resolved, root, order));
      order += 1;
    }
  }
  const seen = new Set<string>();
  for (const tutorial of tutorials) {
    if (seen.has(tutorial.name)) {
      throw tutorialError(`Duplicate tutorial name "${tutorial.name}".`);
    }
    seen.add(tutorial.name);
  }
  return tutorials;
}
