import { createRequire } from "node:module";
import path from "node:path";
import { DocsBuildError } from "../../generator/diagnostics";
import type { DocsBuildContext } from "../DocsBuildTarget";
import type { AngularBuildHost } from "./angular-build-host";
import { REQUIRED_PACKAGES } from "./angular-build-utils";

/**
 * @description Validates that the environment and snapshot are compatible with the Angular target.
 * @summary Runs dependency resolution checks followed by cross-framework preview checks.
 * @param {AngularBuildHost} host - Shared host providing the package root and snapshot access.
 * @param {DocsBuildContext} context - The build context to validate against.
 * @returns {Promise<void>} Resolves when both dependency and preview validation pass.
 * @throws {DocsBuildError} When required packages are missing or unsupported previews are
 * present.
 * @function validateAngularTarget
 * @category Build
 * @memberOf module:docaf.build
 */
export async function validateAngularTarget(
  host: AngularBuildHost,
  context: DocsBuildContext
): Promise<void> {
  await validateDependencies(host, context);
  await validatePreviews(host, context);
}

/**
 * @description Verifies that every required Angular/Ionic/decaf package is resolvable.
 * @summary Checks each entry in {@link REQUIRED_PACKAGES} from the project root first and then
 * from the docaf package root, collecting every missing package into a single
 * {@link DocsBuildError} with code `DOCS_ANGULAR_DEPENDENCY`.
 * @param {AngularBuildHost} host - Shared host providing the package root.
 * @param {DocsBuildContext} context - The build context providing the project root.
 * @returns {Promise<void>} Resolves when all required packages resolve.
 * @throws {DocsBuildError} When one or more required packages cannot be resolved.
 * @function validateDependencies
 * @category Build
 * @memberOf module:docaf.build
 */
async function validateDependencies(
  host: AngularBuildHost,
  context: DocsBuildContext
): Promise<void> {
  const requireFromProject = createRequire(
    path.join(context.projectRoot, "package.json")
  );
  const requireFromPackage = createRequire(
    path.join(host.packageRoot, "package.json")
  );
  const missing: string[] = [];
  for (const dependency of REQUIRED_PACKAGES) {
    try {
      requireFromProject.resolve(`${dependency}/package.json`);
      continue;
    } catch {
      // Fall back to the docaf install, which owns the Angular toolchain.
    }
    try {
      requireFromPackage.resolve(`${dependency}/package.json`);
    } catch {
      missing.push(dependency);
    }
  }
  if (missing.length) {
    throw new DocsBuildError(
      missing.map((dependency) => ({
        severity: "error" as const,
        code: "DOCS_ANGULAR_DEPENDENCY",
        message: `The Angular docs target requires "${dependency}" in ${context.projectRoot}. Install it before building.`,
      }))
    );
  }
}

/**
 * @description Rejects snapshots containing previews for unsupported frameworks.
 * @summary Reads the snapshot through the host and reports every component preview whose
 * `framework` is set to something other than `angular` or `unknown`, throwing a single
 * {@link DocsBuildError} with code `DOCS_CROSS_FRAMEWORK_PREVIEW`.
 * @param {AngularBuildHost} host - Shared host used to read the snapshot.
 * @param {DocsBuildContext} context - The build context used to read the snapshot.
 * @returns {Promise<void>} Resolves when no unsupported previews are present.
 * @throws {DocsBuildError} When any preview targets a non-Angular framework.
 * @function validatePreviews
 * @category Build
 * @memberOf module:docaf.build
 */
async function validatePreviews(
  host: AngularBuildHost,
  context: DocsBuildContext
): Promise<void> {
  const snapshot = await host.readSnapshot(context);
  const unsupported = snapshot.tables.componentPreviews.filter(
    (preview) =>
      preview.framework &&
      preview.framework !== "angular" &&
      preview.framework !== "unknown"
  );
  if (unsupported.length) {
    throw new DocsBuildError(
      unsupported.map((preview) => ({
        severity: "error" as const,
        code: "DOCS_CROSS_FRAMEWORK_PREVIEW",
        message: `Preview "${preview.uid}" targets "${preview.framework}". The Angular target can only render Angular previews natively; configure an isolated preview runtime instead of silently skipping it.`,
      }))
    );
  }
}
