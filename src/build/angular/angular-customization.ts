import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { DocsBuildError } from "../../generator/diagnostics";
import { chooseSlogan } from "../slogans";
import type { DocsBuildContext } from "../DocsBuildTarget";
import type {
  AngularBuildHost,
  AngularDocsCustomization,
} from "./angular-build-host";
import { deterministicRandom } from "./angular-build-utils";

/**
 * @description Resolves and stages the project's Angular docs site customization.
 * @summary Copies the configured logo (or falls back to the bundled decaf icon as
 * `favicon.png`) and static files into the scaffold's `public` directory, validates and copies
 * local CSS files (rejecting non-https remote URLs and missing local files with a
 * {@link DocsBuildError} carrying `DOCAF_CONFIG_CUSTOMIZATION`), preserves https stylesheet
 * URLs, and selects a deterministic footer slogan from the project name and version.
 * @param {AngularBuildHost} host - Shared host providing the package root and customization slot.
 * @param {DocsBuildContext} context - The active build context with project root and config.
 * @param {string} appDir - Root of the scaffolded Angular application.
 * @returns {Promise<AngularDocsCustomization>} The resolved customization (logo, title, nav
 * links, tracking code, slogan, and CSS hrefs) used by the scaffold and static renderer.
 * @throws {DocsBuildError} When a configured CSS URL is not https or a configured CSS file does
 * not exist.
 * @function prepareCustomization
 * @category Build
 * @memberOf module:docaf.build
 */
export async function prepareCustomization(
  host: AngularBuildHost,
  context: DocsBuildContext,
  appDir: string
): Promise<AngularDocsCustomization> {
  const config = context.config.customization ?? {};
  const publicDir = path.join(appDir, "public");
  await fs.mkdir(publicDir, { recursive: true });
  let logo = config.logo;
  if (logo) {
    const candidate = path.isAbsolute(logo)
      ? logo
      : path.resolve(context.projectRoot, logo);
    if (existsSync(candidate)) {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) {
        const fileName = path.basename(candidate);
        await fs.copyFile(candidate, path.join(publicDir, fileName));
        logo = fileName;
      }
    }
  }
  if (!logo) {
    const iconSource = path.join(host.packageRoot, "assets", "decaf-icon.png");
    if (existsSync(iconSource)) {
      await fs.copyFile(iconSource, path.join(publicDir, "favicon.png"));
      logo = "favicon.png";
    }
  }
  for (const entry of config.staticFiles ?? []) {
    const candidate = path.isAbsolute(entry)
      ? entry
      : path.resolve(context.projectRoot, entry);
    if (!existsSync(candidate)) continue;
    const target = path.join(publicDir, path.basename(candidate));
    await fs.rm(target, { recursive: true, force: true });
    await fs.cp(candidate, target, { recursive: true });
  }
  const css: string[] = [];
  for (const [index, entry] of (config.css ?? []).entries()) {
    if (/^https?:\/\//i.test(entry)) {
      if (!/^https:\/\//i.test(entry)) {
        throw new DocsBuildError([
          {
            severity: "error",
            code: "DOCAF_CONFIG_CUSTOMIZATION",
            message: `--css URL "${entry}" must use https.`,
          },
        ]);
      }
      css.push(entry);
      continue;
    }
    const candidate = path.isAbsolute(entry)
      ? entry
      : path.resolve(context.projectRoot, entry);
    if (!existsSync(candidate) || !(await fs.stat(candidate)).isFile()) {
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCAF_CONFIG_CUSTOMIZATION",
          message: `--css file "${entry}" does not exist.`,
        },
      ]);
    }
    const base = path.basename(candidate);
    const fileName = css.includes(base) ? `docs-theme-${index}-${base}` : base;
    await fs.copyFile(candidate, path.join(publicDir, fileName));
    css.push(fileName);
  }
  return {
    logo,
    title: config.title,
    navLinks: config.navLinks ?? [],
    trackingCode: config.trackingCode,
    slogan: chooseSlogan(
      context.projectRoot,
      deterministicRandom(
        `${context.config.project?.name ?? ""}:${
          context.config.project?.version ?? ""
        }`
      )
    ),
    css,
  };
}
