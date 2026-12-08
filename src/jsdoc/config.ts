import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

/**
 * Default globs excluded from every `jsdoc -t` migration build.
 */
export const DOCAF_DEFAULT_EXCLUDES = [
  "**/*.spec.ts",
  "**/*.test.ts",
  "**/*.d.ts",
];

const LOG_PREFIX = "[docaf jsdoc]";

/**
 * A single navigation link declared in a JSDoc template configuration.
 *
 * Mirrors the `templates.*.navLinks` entries of a `jsdoc -c` config. Only `label` plus `href` or
 * `url` are meaningful; other fields are ignored by the translation.
 */
export interface JsdocLink {
  label?: string;
  href?: string;
  url?: string;
}

/**
 * The `source` block of a JSDoc config.
 *
 * JSDoc accepts either explicit `include`/`exclude` lists or regular-expression `includePattern`/
 * `excludePattern` matchers; docaf translates both forms into globs before invoking `docaf build`.
 */
export interface JsdocSource {
  include?: string | string[];
  exclude?: string | string[];
  includePattern?: string;
  excludePattern?: string;
}

/**
 * The subset of a JSDoc template (e.g. `better-docs`) docaf reads from a config.
 *
 * Captures branding and static assets such as the title, logo, nav links, stylesheets, and
 * tracking snippet. Fields docaf does not understand are simply not translated.
 */
export interface JsdocTemplate {
  name?: string;
  title?: string;
  logo?: string;
  navLinks?: JsdocLink | JsdocLink[];
  css?: string | string[];
  trackingCode?: string;
  staticFiles?: string | string[];
}

/**
 * The `opts` block of a JSDoc config plus positional command-line arguments.
 *
 * Keeps the common JSDoc options (`-c`/`configure`, `destination`, `tutorials`) and the parsed
 * positional list under `_`; unknown keys are retained so the translation can ignore them safely.
 */
export interface JsdocOpts {
  _?: Array<string | number>;
  configure?: string;
  c?: string;
  destination?: string;
  tutorials?: string | string[];
  [key: string]: unknown;
}

/**
 * A parsed JSDoc configuration file (`jsdoc -c`) as consumed by the docaf shim.
 *
 * Holds the `source`, `opts`, and `templates` sections plus an optional TypeScript `tsconfig`
 * override. Extra keys from the original file are preserved but unused.
 */
export interface JsdocConfig {
  source?: JsdocSource;
  opts?: JsdocOpts;
  templates?: Record<string, JsdocTemplate>;
  typescript?: { tsconfig?: string };
  [key: string]: unknown;
}

/**
 * Input for {@link translateJsdocConfig}: the parsed config, extra CLI options, and working dir.
 *
 * `cwd` defaults to `process.cwd()` when omitted and is used to resolve relative config paths.
 */
export interface TranslateInput {
  conf?: JsdocConfig;
  opts?: JsdocOpts;
  cwd?: string;
}

interface JsdocGlobalEnv {
  conf?: JsdocConfig;
  opts?: JsdocOpts;
}

interface TsConfigLike {
  compilerOptions?: {
    allowJs?: boolean;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

function jsdocEnv(): JsdocGlobalEnv | undefined {
  const scope = globalThis as typeof globalThis & { env?: JsdocGlobalEnv };
  return scope.env;
}

/** Writes a warning to stderr prefixed with the docaf JSDoc log tag. */
export function warn(message: string): void {
  process.stderr.write(`${LOG_PREFIX} ${message}\n`);
}

/**
 * Normalizes a possibly-scalar, possibly-array value into a plain array.
 *
 * `undefined`, `null`, and the empty string yield `[]`; arrays are shallow-copied; any other value
 * becomes a single-element array. Used for JSDoc options that accept either a string or a list.
 */
export function asArray<T>(value: T | readonly T[] | null | undefined): T[] {
  if (value === undefined || value === null || (value as unknown) === "") {
    return [];
  }
  return Array.isArray(value) ? [...value] : [value as T];
}

/** Converts Windows path separators to POSIX `/` in a stringified value. */
export function toPosix(value: unknown): string {
  return String(value).replace(/\\/g, "/");
}

/**
 * Removes JavaScript comments, trailing commas, and a leading BOM from JSON-like text.
 *
 * Lets the shim parse the annotated JSON files people commonly hand-write for JSDoc configs.
 */
export function stripComments(text: string): string {
  return String(text)
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/^\uFEFF/, "");
}

/**
 * Parses JSON, falling back to comment/trailing-comma stripping when strict parsing fails.
 *
 * Throws only when the stripped text is still not valid JSON.
 */
export function parseJsonLoose(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(stripComments(text));
  }
}

/**
 * Locates the JSDoc config file to translate, in priority order.
 *
 * Checks `DOCAF_JSDOC_CONFIG`, the `configure`/`c` options, the global JSDoc env, `-c`/
 * `--configure` flags on `process.argv`, then the conventional `workdocs/jsdocs.json`,
 * `jsdoc.json`, and `jsdoc.conf.json` in the current directory. Returns the first candidate that
 * exists as a file, or `undefined` when none does.
 */
export function resolveJsdocConfigPath(opts?: JsdocOpts): string | undefined {
  const candidates: string[] = [];
  const add = (value: unknown): void => {
    if (typeof value === "string" && value.trim()) candidates.push(value.trim());
  };

  add(process.env.DOCAF_JSDOC_CONFIG);
  if (opts) {
    add(opts.configure);
    add(opts.c);
  }
  const env = jsdocEnv();
  if (env && env.opts) {
    add(env.opts.configure);
    add(env.opts.c);
  }
  const argv = process.argv || [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-c" || arg === "--configure") add(argv[index + 1]);
    else if (arg.startsWith("--configure=")) add(arg.slice("--configure=".length));
    else if (arg.startsWith("-c=")) add(arg.slice(3));
  }
  add(path.join(process.cwd(), "workdocs", "jsdocs.json"));
  add(path.join(process.cwd(), "jsdoc.json"));
  add(path.join(process.cwd(), "jsdoc.conf.json"));

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    const resolved = path.resolve(process.cwd(), candidate);
    try {
      if (fs.statSync(resolved).isFile()) return resolved;
    } catch {
      /* keep looking */
    }
  }
  return undefined;
}

/**
 * Reads and parses the JSDoc config, preferring a config already present on the global env.
 *
 * Falls back to {@link resolveJsdocConfigPath}, then parses the file as loose JSON and, if that
 * fails, via `require`. Returns an empty config (with a warning) when no file is found or it cannot
 * be read, so translation still proceeds from CLI options alone.
 */
export function readConfig(opts?: JsdocOpts): JsdocConfig {
  const env = jsdocEnv();
  if (env && env.conf && typeof env.conf === "object") {
    return env.conf;
  }

  const configPath = resolveJsdocConfigPath(opts);
  if (!configPath) {
    warn("no jsdoc config found; using JSDoc options only");
    return {};
  }

  try {
    return parseJsonLoose(fs.readFileSync(configPath, "utf8")) as JsdocConfig;
  } catch (error) {
    try {
      const requireFromCwd = createRequire(
        path.join(process.cwd(), "__docaf_jsdoc_config__.cjs")
      );
      return requireFromCwd(configPath) as JsdocConfig;
    } catch {
      warn(`could not read ${configPath}: ${(error as Error).message}`);
      return {};
    }
  }
}

/** Compiles a regular expression, returning `undefined` instead of throwing on invalid input. */
export function safeRegex(pattern: string): RegExp | undefined {
  try {
    return new RegExp(String(pattern));
  } catch {
    return undefined;
  }
}

/**
 * Reads and loosely parses a `tsconfig` file relative to `cwd`.
 *
 * Returns an empty object when the file is missing or unparsable, so callers can treat compiler
 * options as absent rather than failing the whole translation.
 */
export function readTsconfig(cwd: string, tsconfig: string): TsConfigLike {
  try {
    return parseJsonLoose(
      fs.readFileSync(path.resolve(cwd, tsconfig), "utf8")
    ) as TsConfigLike;
  } catch {
    return {};
  }
}

/** Returns whether `entry` resolves to an existing directory below `cwd`. */
export function isDirectory(cwd: string, entry: string): boolean {
  try {
    return fs.statSync(path.resolve(cwd, entry)).isDirectory();
  } catch {
    return false;
  }
}

/** Returns whether a value contains glob metacharacters (`*`, `?`, `[`, `]`, `{`, `}`). */
export function hasGlobMagic(value: string): boolean {
  return /[*?[\]{}]/.test(value);
}

/**
 * Normalizes a source entry to a POSIX path relative to `cwd`.
 *
 * Absolute paths inside `cwd` are made relative, backslashes become `/`, a leading `./` is removed,
 * and whitespace is trimmed. Absolute paths outside `cwd` and empty inputs are handled by returning
 * them unchanged (empty string for blank input).
 */
export function normalizeEntry(entry: string, cwd: string): string {
  let value = toPosix(entry).trim();
  if (!value) return "";
  if (path.isAbsolute(value)) {
    const relative = path.relative(cwd, value);
    if (!relative.startsWith("..")) value = toPosix(relative);
  }
  return value.replace(/^\.\//, "");
}

/**
 * Chooses the source file extensions to include.
 *
 * Starts from `ts`/`tsx` (adding `js`/`jsx` when the tsconfig sets `allowJs`), narrows the set with
 * the `source.includePattern` regex when present, and falls back to `["ts"]` when nothing matches.
 */
export function extensionsFor(
  source: JsdocSource | undefined,
  cwd: string,
  tsconfig: string
): string[] {
  const pattern =
    source && source.includePattern ? String(source.includePattern) : "";
  const checker = pattern ? safeRegex(pattern) : undefined;
  const compilerOptions = readTsconfig(cwd, tsconfig).compilerOptions || {};
  const allowJs = Boolean(compilerOptions.allowJs);
  const candidates = ["ts", "tsx"];
  if (allowJs) candidates.push("js", "jsx");

  let extensions = candidates.filter((extension) =>
    checker ? checker.test(`x.${extension}`) : true
  );
  if (!extensions.length) {
    extensions = ["js", "jsx"].filter((extension) =>
      checker ? checker.test(`x.${extension}`) : false
    );
  }
  return extensions.length ? extensions : ["ts"];
}

/**
 * Translates the JSDoc `source.include` (or positional CLI entries) into glob patterns.
 *
 * Prefers configured `include` entries, then positional arguments. Directory entries expand to a
 * recursive glob for each source extension from {@link extensionsFor}; explicit globs and file
 * paths are kept as-is. Defaults to a recursive TypeScript glob under `src` when nothing is
 * configured.
 */
export function includeGlobs(
  source: JsdocSource | undefined,
  opts: JsdocOpts | undefined,
  cwd: string,
  tsconfig: string
): string[] {
  const configured = asArray(source && source.include)
    .map((entry) => normalizeEntry(entry, cwd))
    .filter(Boolean);
  const positional = asArray(opts && opts._)
    .filter(
      (entry): entry is string => typeof entry === "string" && !entry.startsWith("-")
    )
    .map((entry) => normalizeEntry(entry, cwd))
    .filter(Boolean);
  const entries = configured.length ? configured : positional;

  if (!entries.length) return ["src/**/*.ts"];

  const extensions = extensionsFor(source, cwd, tsconfig);
  const globs: string[] = [];
  for (const entry of entries) {
    if (hasGlobMagic(entry) || /\.[a-z0-9]+$/i.test(entry)) {
      globs.push(entry);
      continue;
    }
    const base = entry.replace(/\/+$/, "");
    if (isDirectory(cwd, base)) {
      for (const extension of extensions) globs.push(`${base}/**/*.${extension}`);
    } else {
      globs.push(base);
    }
  }
  return [...new Set(globs)];
}

/**
 * Converts a JSDoc exclude regular expression into equivalent glob patterns.
 *
 * Rewrites the regex subset JSDoc configs use (`^`/`$` anchors, escaped slashes and dots, `.*` and
 * `.+`, and `(a|b)` groups) into glob syntax, expands brace groups, and returns one or more globs.
 * Returns `[]` for patterns that cannot be represented as globs, letting callers warn and skip.
 */
export function regexToGlobs(pattern: string): string[] {
  let value = String(pattern || "").trim();
  if (!value) return [];

  value = value.replace(/^\^/, "").replace(/\$$/, "");
  value = value.replace(/\\\//g, "/");
  value = value.replace(/\.\*/g, "**");
  value = value.replace(/\.\+/g, "*");
  value = value.replace(/\\\./g, ".");
  value = value.replace(
    /\(([^()|]+(?:\|[^()|]+)+)\)/g,
    (_match, inner: string) => `{${inner.split("|").join(",")}}`
  );
  if (value.startsWith("./")) value = value.slice(2);
  value = value.replace(/^\*\*\./, "**/*.");
  if (value.endsWith("/")) value = `${value}**`;
  if (!value.includes("/") && !value.startsWith("**")) value = `**/${value}`;
  if (!/[*?[\]{}]/.test(value) && !/\.[a-z0-9]+$/i.test(value)) {
    value = `${value}/**`;
  }
  if (/[\\^$+()|]/.test(value)) return [];

  const expanded: string[] = [];
  (function expand(current: string): void {
    const match = current.match(/\{([^{}]+)\}/);
    if (!match) {
      expanded.push(current);
      return;
    }
    for (const option of match[1].split(",")) {
      expand(
        current.slice(0, match.index) +
          option +
          current.slice(match.index! + match[0].length)
      );
    }
  })(value);
  return expanded;
}

/**
 * Translates the JSDoc `source.exclude` and `source.excludePattern` into glob patterns.
 *
 * Directory entries become `<dir>/**`; other entries and the regex `excludePattern` go through
 * {@link regexToGlobs}. Unrepresentable patterns are warned about and skipped. The result always
 * includes {@link DOCAF_DEFAULT_EXCLUDES}, and is empty only when nothing was configured.
 */
export function excludeGlobs(
  source: JsdocSource | undefined,
  cwd: string
): string[] {
  const mapped: string[] = [];
  for (const entry of asArray(source && source.exclude)) {
    const normalized = normalizeEntry(entry, cwd);
    if (!normalized) continue;
    if (isDirectory(cwd, normalized)) {
      mapped.push(`${normalized.replace(/\/+$/, "")}/**`);
    } else {
      const globs = regexToGlobs(normalized);
      if (!globs.length) {
        warn(`unsupported source.exclude pattern "${entry}" (skipped)`);
      }
      mapped.push(...globs);
    }
  }
  if (
    source &&
    typeof source.excludePattern === "string" &&
    source.excludePattern.trim()
  ) {
    const globs = regexToGlobs(source.excludePattern);
    if (!globs.length) {
      warn(
        `unsupported source.excludePattern "${source.excludePattern}" (skipped)`
      );
    }
    mapped.push(...globs);
  }

  if (!mapped.length) return [];
  return [...new Set([...DOCAF_DEFAULT_EXCLUDES, ...mapped])];
}
