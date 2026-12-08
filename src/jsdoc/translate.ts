import {
  asArray,
  excludeGlobs,
  includeGlobs,
  type JsdocConfig,
  type JsdocOpts,
  type JsdocTemplate,
  type TranslateInput,
} from "./config";

/**
 * Maps a JSDoc configuration (the same file passed to `jsdoc -c`) onto the
 * equivalent `docaf build` command line.
 *
 * JSDoc doclets are intentionally ignored: docaf reads the TypeScript sources
 * itself. Only `source`, `opts`, and `templates["better-docs"]` are translated.
 */
export function translateJsdocConfig(input: TranslateInput): string[] {
  const options = input || {};
  const conf: JsdocConfig = options.conf || {};
  const opts: JsdocOpts = options.opts || {};
  const cwd = options.cwd || process.cwd();
  const mergedOpts: JsdocOpts = { ...(conf.opts || {}), ...opts };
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
  const betterDocs: JsdocTemplate = templates["better-docs"] || {};
  const defaultTemplate: JsdocTemplate = templates.default || {};

  if (betterDocs.name) args.push("--project-name", String(betterDocs.name));
  if (betterDocs.title) args.push("--title", String(betterDocs.title));
  if (betterDocs.logo) args.push("--logo", String(betterDocs.logo));

  const navLinks: string[] = [];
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
