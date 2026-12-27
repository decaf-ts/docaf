import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { AngularBuildHost } from "./angular-build-host";

/**
 * @description Resolves the root directory of an installed package.
 * @summary First resolves `<spec>/package.json` and returns its real directory. When that fails,
 * it resolves the package entry point, walks upward until it finds a `package.json`, and returns
 * that directory. Returns `undefined` when the package cannot be resolved.
 * @param {NodeRequire} requireFrom - Require function anchored at the package's `package.json`.
 * @param {string} spec - The package specifier to resolve.
 * @returns {string | undefined} The package root directory, or `undefined` when unresolvable.
 * @function resolveRequiredPackageRoot
 * @category Build
 * @memberOf module:docaf.build
 */
export function resolveRequiredPackageRoot(
  requireFrom: NodeRequire,
  spec: string
): string | undefined {
  try {
    return path.dirname(
      realpathSync(requireFrom.resolve(`${spec}/package.json`))
    );
  } catch {
    // Fall back to resolving the package entry point.
  }
  try {
    let current = path.dirname(realpathSync(requireFrom.resolve(spec)));
    while (current !== path.dirname(current)) {
      if (existsSync(path.join(current, "package.json"))) return current;
      current = path.dirname(current);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * @description Resolves a dependency's `package.json`, preferring the project over the package.
 * @summary Tries to resolve `<dependency>/package.json` from the documented project first and
 * falls back to the docaf package's own resolution when the project does not install it.
 * @param {NodeRequire} requireFromProject - Require function anchored at the project root.
 * @param {NodeRequire} requireFromPackage - Require function anchored at the docaf package.
 * @param {string} dependency - The package name to resolve.
 * @returns {string} Path to the resolved dependency's `package.json`.
 * @function resolveDependency
 * @category Build
 * @memberOf module:docaf.build
 */
export function resolveDependency(
  requireFromProject: NodeRequire,
  requireFromPackage: NodeRequire,
  dependency: string
): string {
  try {
    return requireFromProject.resolve(`${dependency}/package.json`);
  } catch {
    return requireFromPackage.resolve(`${dependency}/package.json`);
  }
}

/**
 * @description Stages a local copy of `@decaf-ts/for-angular` when it resolves a different Angular core.
 * @summary Compares the Angular core resolved by the project (or docaf package) with the Angular
 * core resolved from the installed `@decaf-ts/for-angular`, returning `undefined` when they
 * match or the for-angular build artifacts are missing. Otherwise copies for-angular's FESM
 * bundle, type declarations, and rewritten manifest into the scaffold's `.docaf-deps` tree
 * under a content-independent staged package name, symlink each undeclared dependency that the
 * consumer cannot resolve so it resolves from the docaf package instead, and return the staged
 * package directory so the generated tsconfig can alias `@decaf-ts/for-angular` to it.
 * @param {AngularBuildHost} host - Shared host providing the package root and dependency context.
 * @param {string} appDir - Root of the scaffolded Angular application.
 * @param {NodeRequire} requireFromProject - Require function anchored at the project root.
 * @param {NodeRequire} requireFromPackage - Require function anchored at the docaf package.
 * @returns {Promise<string | undefined>} The staged package root, or `undefined` when no staging
 * is needed.
 * @function stageLinkedForAngular
 * @category Build
 * @memberOf module:docaf.build
 */
export async function stageLinkedForAngular(
  host: AngularBuildHost,
  appDir: string,
  requireFromProject: NodeRequire,
  requireFromPackage: NodeRequire
): Promise<string | undefined> {
  const forAngularPackageJson = resolveDependency(
    requireFromProject,
    requireFromPackage,
    "@decaf-ts/for-angular"
  );
  const forAngularRoot = path.dirname(forAngularPackageJson);
  const consumerAngularRoot =
    resolveRequiredPackageRoot(requireFromProject, "@angular/core") ??
    resolveRequiredPackageRoot(requireFromPackage, "@angular/core");
  const forAngularRequire = createRequire(forAngularPackageJson);
  const forAngularAngularRoot = resolveRequiredPackageRoot(
    forAngularRequire,
    "@angular/core"
  );
  if (
    !consumerAngularRoot ||
    !forAngularAngularRoot ||
    consumerAngularRoot === forAngularAngularRoot
  ) {
    return undefined;
  }
  const fesmPath = path.join(
    forAngularRoot,
    "fesm2022",
    "decaf-ts-for-angular.mjs"
  );
  const typesPath = path.join(
    forAngularRoot,
    "types",
    "decaf-ts-for-angular.d.ts"
  );
  if (
    !existsSync(path.join(forAngularRoot, "package.json")) ||
    !existsSync(fesmPath) ||
    !existsSync(typesPath)
  ) {
    return undefined;
  }
  const stageRoot = path.join(appDir, ".docaf-deps");
  const stagedForAngular = path.join(stageRoot, "for-angular");
  await fs.rm(stageRoot, { recursive: true, force: true });
  await fs.mkdir(path.join(stagedForAngular, "fesm2022"), {
    recursive: true,
  });
  await fs.mkdir(path.join(stagedForAngular, "types"), {
    recursive: true,
  });
  await fs.copyFile(
    fesmPath,
    path.join(stagedForAngular, "fesm2022", "decaf-ts-for-angular.mjs")
  );
  await fs.copyFile(
    typesPath,
    path.join(stagedForAngular, "types", "decaf-ts-for-angular.d.ts")
  );
  const manifest = JSON.parse(
    await fs.readFile(forAngularPackageJson, "utf8")
  ) as {
    name?: string;
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    [key: string]: unknown;
  };
  const stagedName = `@decaf-ts/docaf-staged-for-angular-${createHash("sha256")
    .update(appDir)
    .digest("hex")
    .slice(0, 12)}`;
  await fs.writeFile(
    path.join(stagedForAngular, "package.json"),
    `${JSON.stringify({ ...manifest, name: stagedName }, null, 2)}\n`,
    "utf8"
  );
  const dependencies = [
    ...new Set([
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.peerDependencies ?? {}),
    ]),
  ];
  const stagedModules = path.join(stageRoot, "node_modules");
  await fs.mkdir(stagedModules, { recursive: true });
  for (const dependency of dependencies) {
    const fromConsumer =
      resolveRequiredPackageRoot(requireFromProject, dependency) ??
      resolveRequiredPackageRoot(requireFromPackage, dependency);
    if (fromConsumer) continue;
    const dependencyRoot = resolveRequiredPackageRoot(
      forAngularRequire,
      dependency
    );
    if (!dependencyRoot) continue;
    const linkPath = path.join(stagedModules, dependency);
    await fs.mkdir(path.dirname(linkPath), { recursive: true });
    try {
      await fs.symlink(dependencyRoot, linkPath, "dir");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  return stagedForAngular;
}

/**
 * @description Ensures the scaffolded app can resolve Angular dependencies at build time.
 * @summary Returns early when the scaffold already has its own `node_modules` or resolves
 * `@angular/core` through a parent directory. Otherwise symlinks the docaf package's
 * `node_modules` directory into the scaffold when it exists; a failed symlink is ignored because
 * module resolution may still succeed through a parent directory.
 * @param {AngularBuildHost} host - Shared host providing the package root.
 * @param {string} appDir - Root of the scaffolded Angular application.
 * @returns {Promise<void>} Resolves when dependency resolution has been prepared or skipped.
 * @function ensureDependencies
 * @category Build
 * @memberOf module:docaf.build
 */
export async function ensureDependencies(
  host: AngularBuildHost,
  appDir: string
): Promise<void> {
  const localModules = path.join(appDir, "node_modules");
  if (existsSync(localModules)) return;
  try {
    createRequire(path.join(appDir, "package.json")).resolve(
      "@angular/core/package.json"
    );
    return;
  } catch {
    // Fall through to a workspace link.
  }
  const projectModules = path.join(host.packageRoot, "node_modules");
  if (!existsSync(projectModules)) return;
  try {
    await fs.symlink(projectModules, localModules, "dir");
  } catch {
    // Resolution may still succeed through a parent node_modules directory.
  }
}
