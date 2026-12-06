/* eslint-disable @typescript-eslint/no-require-imports */
// This file is a CommonJS JSDoc template loaded by `require()` from JSDoc;
// ESM imports are not available in that context.
"use strict";

/**
 * JSDoc template compatibility shim.
 *
 * JSDoc loads `publish.js` from the directory passed to `-t`. This shim lets a
 * project keep its existing `jsdocs.json` and replace BetterDocs with docaf:
 *
 *   npx jsdoc -c ./workdocs/jsdocs.json -t ./node_modules/@decaf-ts/docaf
 *
 * The shim does not consume JSDoc doclets. It reads the same config file,
 * maps `source`, `opts`, and `templates["better-docs"]` onto docaf CLI flags,
 * then runs the docaf build. `decaf docs build` remains the canonical path;
 * this file exists so `-t` stays a valid migration path.
 */

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const PACKAGE_ROOT = path.resolve(__dirname, "..");
const DOCAF_BIN = path.join(PACKAGE_ROOT, "bin", "docaf.mjs");
const LOG_PREFIX = "[docaf jsdoc]";

const DOCAF_DEFAULT_EXCLUDES = [
  "**/*.spec.ts",
  "**/*.test.ts",
  "**/*.d.ts",
];

function warn(message) {
  process.stderr.write(`${LOG_PREFIX} ${message}\n`);
}

function asArray(value) {
  if (value === undefined || value === null || value === "") return [];
  return Array.isArray(value) ? value : [value];
}

function toPosix(value) {
  return String(value).replace(/\\/g, "/");
}

function stripComments(text) {
  return String(text)
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/^\uFEFF/, "");
}

function parseJsonLoose(text) {
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(stripComments(text));
  }
}

function resolveJsdocConfigPath(opts) {
  const candidates = [];
  const add = (value) => {
    if (typeof value === "string" && value.trim()) candidates.push(value.trim());
  };

  add(process.env.DOCAF_JSDOC_CONFIG);
  if (opts) {
    add(opts.configure);
    add(opts.c);
  }
  if (typeof globalThis !== "undefined" && globalThis.env) {
    const env = globalThis.env;
    if (env.opts) {
      add(env.opts.configure);
      add(env.opts.c);
    }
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

  const seen = new Set();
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

function readConfig(opts) {
  if (
    typeof globalThis !== "undefined" &&
    globalThis.env &&
    globalThis.env.conf &&
    typeof globalThis.env.conf === "object"
  ) {
    return globalThis.env.conf;
  }

  const configPath = resolveJsdocConfigPath(opts);
  if (!configPath) {
    warn("no jsdoc config found; using JSDoc options only");
    return {};
  }

  try {
    return parseJsonLoose(fs.readFileSync(configPath, "utf8"));
  } catch (error) {
    try {
      return require(configPath);
    } catch {
      warn(`could not read ${configPath}: ${error.message}`);
      return {};
    }
  }
}

function safeRegex(pattern) {
  try {
    return new RegExp(String(pattern));
  } catch {
    return undefined;
  }
}

function readTsconfig(cwd, tsconfig) {
  try {
    return parseJsonLoose(
      fs.readFileSync(path.resolve(cwd, tsconfig), "utf8")
    );
  } catch {
    return {};
  }
}

function isDirectory(cwd, entry) {
  try {
    return fs.statSync(path.resolve(cwd, entry)).isDirectory();
  } catch {
    return false;
  }
}

function hasGlobMagic(value) {
  return /[*?[\]{}]/.test(value);
}

function normalizeEntry(entry, cwd) {
  let value = toPosix(entry).trim();
  if (!value) return "";
  if (path.isAbsolute(value)) {
    const relative = path.relative(cwd, value);
    if (!relative.startsWith("..")) value = toPosix(relative);
  }
  return value.replace(/^\.\//, "");
}

function extensionsFor(source, cwd, tsconfig) {
  const pattern = source && source.includePattern
    ? String(source.includePattern)
    : "";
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

function includeGlobs(source, opts, cwd, tsconfig) {
  const configured = asArray(source && source.include)
    .map((entry) => normalizeEntry(entry, cwd))
    .filter(Boolean);
  const positional = asArray(opts && opts._)
    .filter((entry) => typeof entry === "string" && !entry.startsWith("-"))
    .map((entry) => normalizeEntry(entry, cwd))
    .filter(Boolean);
  const entries = configured.length ? configured : positional;

  if (!entries.length) return ["src/**/*.ts"];

  const extensions = extensionsFor(source, cwd, tsconfig);
  const globs = [];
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

function regexToGlobs(pattern) {
  let value = String(pattern || "").trim();
  if (!value) return [];

  value = value.replace(/^\^/, "").replace(/\$$/, "");
  value = value.replace(/\\\//g, "/");
  value = value.replace(/\.\*/g, "**");
  value = value.replace(/\.\+/g, "*");
  value = value.replace(/\\\./g, ".");
  value = value.replace(
    /\(([^()|]+(?:\|[^()|]+)+)\)/g,
    (_match, inner) => `{${inner.split("|").join(",")}}`
  );
  if (value.startsWith("./")) value = value.slice(2);
  value = value.replace(/^\*\*\./, "**/*.");
  if (value.endsWith("/")) value = `${value}**`;
  if (!value.includes("/") && !value.startsWith("**")) value = `**/${value}`;
  if (!/[*?[\]{}]/.test(value) && !/\.[a-z0-9]+$/i.test(value)) {
    value = `${value}/**`;
  }
  if (/[\\^$+()|]/.test(value)) return [];

  const expanded = [];
  (function expand(current) {
    const match = current.match(/\{([^{}]+)\}/);
    if (!match) {
      expanded.push(current);
      return;
    }
    for (const option of match[1].split(",")) {
      expand(
        current.slice(0, match.index) +
          option +
          current.slice(match.index + match[0].length)
      );
    }
  })(value);
  return expanded;
}

function excludeGlobs(source, cwd) {
  const mapped = [];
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

function translateJsdocConfig(input) {
  const options = input || {};
  const conf = options.conf || {};
  const opts = options.opts || {};
  const cwd = options.cwd || process.cwd();
  const mergedOpts = { ...(conf.opts || {}), ...opts };
  const source = conf.source || {};

  const args = ["build"];
  const tsconfig = String(
    process.env.DOCAF_TSCONFIG ||
      (conf.typescript && conf.typescript.tsconfig) ||
      "./tsconfig.json"
  );
  args.push("--tsconfig", tsconfig);

  const includes = includeGlobs(source, opts, cwd, tsconfig);
  args.push("--include", ...includes);

  const excludes = excludeGlobs(source, cwd);
  if (excludes.length) args.push("--exclude", ...excludes);

  const output = mergedOpts.destination || "./docs";
  args.push("--output", String(output));

  const tutorials = asArray(mergedOpts.tutorials).map(String);
  if (tutorials.length) args.push("--tutorials", ...tutorials);

  const templates = conf.templates || {};
  const betterDocs = templates["better-docs"] || {};
  const defaultTemplate = templates.default || {};

  if (betterDocs.name) args.push("--project-name", String(betterDocs.name));
  if (betterDocs.title) args.push("--title", String(betterDocs.title));
  if (betterDocs.logo) args.push("--logo", String(betterDocs.logo));

  const navLinks = [];
  for (const link of asArray(betterDocs.navLinks)) {
    if (!link || typeof link !== "object") continue;
    const href = link.href || link.url;
    if (link.label && href) navLinks.push(`${link.label}=${href}`);
  }
  if (navLinks.length) args.push("--nav-link", ...navLinks);

  const css = asArray(betterDocs.css ?? defaultTemplate.css).map(String);
  if (css.length) args.push("--css", ...css);

  if (betterDocs.trackingCode) {
    args.push("--tracking-code", String(betterDocs.trackingCode));
  }

  const staticFiles = [
    ...asArray(betterDocs.staticFiles),
    ...asArray(defaultTemplate.staticFiles),
  ].map(String);
  if (staticFiles.length) args.push("--static-files", ...staticFiles);

  return args;
}

function publish(_data, opts) {
  const conf = readConfig(opts);
  const args = translateJsdocConfig({ conf, opts, cwd: process.cwd() });
  // Test/diagnostic hook: print the translated command instead of running the
  // full Angular build.
  if (process.env.DOCAF_JSDOC_DRY_RUN === "1") {
    process.stdout.write(`${JSON.stringify(args)}\n`);
    return;
  }
  const result = spawnSync(process.execPath, [DOCAF_BIN, ...args], {
    cwd: process.cwd(),
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`docaf build failed with exit code ${result.status}`);
  }
}

module.exports = {
  publish,
  translateJsdocConfig,
  resolveJsdocConfigPath,
  regexToGlobs,
  parseJsonLoose,
};
