import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { DocsBuildError } from "../../generator/diagnostics";

/**
 * @description Runs an Angular CLI process and resolves once it exits successfully.
 * @summary Spawns `node <executable> <args>` in `cwd` with `CI=1` and
 * `NG_CLI_ANALYTICS=false`, captures stdout/stderr, and kills the child with `SIGTERM` when
 * `installTimeoutMs` elapses. A zero exit resolves, appending the trailing output to
 * `warnings` when it mentions a warning; any other exit rejects with a
 * {@link DocsBuildError} carrying code `DOCS_ANGULAR_BUILD_FAILED` and the trailing output.
 * @param {string} executable - Path to the script to execute with the current Node binary.
 * @param {string[]} args - Arguments passed to the executable.
 * @param {string} cwd - Working directory for the spawned process.
 * @param {string[]} warnings - Array collecting trailing warning output on success.
 * @param {number} installTimeoutMs - Maximum runtime in milliseconds before the child is killed.
 * @returns {Promise<void>} Resolves when the process exits with code 0.
 * @throws {DocsBuildError} When the process exits non-zero.
 * @function runAngularProcess
 * @category Build
 * @memberOf module:docaf.build
 */
export function runAngularProcess(
  executable: string,
  args: string[],
  cwd: string,
  warnings: string[],
  installTimeoutMs: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [executable, ...args], {
      cwd,
      env: {
        ...process.env,
        CI: "1",
        NG_CLI_ANALYTICS: "false",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
    }, installTimeoutMs);
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) {
        if (/warning/i.test(stdout + stderr))
          warnings.push((stdout + stderr).trim().slice(-4000));
        resolve();
        return;
      }
      reject(
        new DocsBuildError([
          {
            severity: "error",
            code: "DOCS_ANGULAR_BUILD_FAILED",
            message: `Angular application build failed with exit code ${code}.\n${(
              stderr || stdout
            )
              .trim()
              .slice(-6000)}`,
          },
        ])
      );
    });
  });
}

/**
 * @description Resolves the Angular CLI `ng.js` entrypoint for the given package root.
 * @summary Attempts to resolve `@angular/cli/bin/ng.js` through the package's exports, then
 * falls back to locating the file relative to the resolved `@angular/cli/package.json`.
 * @param {string} packageRoot - Directory containing the `package.json` whose dependency tree
 * holds `@angular/cli`.
 * @returns {string} Absolute path to the Angular CLI `ng.js` script.
 * @function resolveNgBinary
 * @category Build
 * @memberOf module:docaf.build
 */
export function resolveNgBinary(packageRoot: string): string {
  const requireFromProject = createRequire(
    path.join(packageRoot, "package.json")
  );
  try {
    return requireFromProject.resolve("@angular/cli/bin/ng.js");
  } catch {
    const cliPackage = requireFromProject.resolve("@angular/cli/package.json");
    return path.join(path.dirname(cliPackage), "bin", "ng.js");
  }
}

/**
 * @description Resolves an esbuild-compatible bundler API from the given package root.
 * @summary Prefers the `esbuild` dependency reachable from `@angular/build` (matching the
 * Angular toolchain's own bundler), falling back to the package root's direct `esbuild`
 * resolution when `@angular/build` is unavailable.
 * @param {string} packageRoot - Directory containing the `package.json` whose dependency tree
 * holds the Angular toolchain.
 * @returns {{ build(options: Record<string, unknown>): Promise<unknown> }} The esbuild API
 * exposing at least a `build` method.
 * @function resolveEsbuild
 * @category Build
 * @memberOf module:docaf.build
 */
export function resolveEsbuild(packageRoot: string): {
  build(options: Record<string, unknown>): Promise<unknown>;
} {
  const requireFromPackage = createRequire(
    path.join(packageRoot, "package.json")
  );
  try {
    const angularBuild = requireFromPackage.resolve(
      "@angular/build/package.json"
    );
    return createRequire(angularBuild)("esbuild");
  } catch {
    return requireFromPackage("esbuild");
  }
}
