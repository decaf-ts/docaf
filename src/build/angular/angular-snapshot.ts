import fs from "node:fs/promises";
import { DocsBuildError } from "../../generator/diagnostics";
import type { DocsBuildContext } from "../DocsBuildTarget";
import type { DocsSnapshotV1 } from "../../snapshot/records";
import {
  DocsSnapshotValidationError,
  validateDocsSnapshot,
} from "../../snapshot/validate";
import type { AngularBuildHost } from "./angular-build-host";

/**
 * @description Reads, validates, and caches the docs snapshot for an Angular build.
 * @summary Returns the host's already-loaded snapshot when present. Otherwise reads the JSON
 * file at `context.snapshotPath`, validates it with {@link validateDocsSnapshot}, caches it on
 * the host, and returns it. Read failures raise a {@link DocsBuildError} with code
 * `DOCS_SNAPSHOT_MISSING`; malformed JSON or validation failures raise code
 * `DOCS_SNAPSHOT_INVALID`.
 * @param {AngularBuildHost} host - Shared host where the validated snapshot is cached.
 * @param {DocsBuildContext} context - The active build context providing the snapshot path.
 * @returns {Promise<DocsSnapshotV1>} The validated docs snapshot.
 * @throws {DocsBuildError} When the snapshot cannot be read, is not valid JSON, or fails
 * validation.
 * @function readSnapshot
 * @category Build
 * @memberOf module:docaf.build
 */
export async function readSnapshot(
  host: AngularBuildHost,
  context: DocsBuildContext
): Promise<DocsSnapshotV1> {
  if (host.snapshot) return host.snapshot;
  let raw: string;
  try {
    raw = await fs.readFile(context.snapshotPath, "utf8");
  } catch (error) {
    throw new DocsBuildError([
      {
        severity: "error",
        code: "DOCS_SNAPSHOT_MISSING",
        message: `Cannot read docs snapshot at ${context.snapshotPath}: ${
          (error as Error).message
        }`,
      },
    ]);
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    validateDocsSnapshot(parsed);
    host.snapshot = parsed;
  } catch (error) {
    if (error instanceof DocsSnapshotValidationError) {
      throw new DocsBuildError([
        {
          severity: "error",
          code: "DOCS_SNAPSHOT_INVALID",
          message: `Docs snapshot at ${context.snapshotPath} failed validation: ${error.message}`,
        },
      ]);
    }
    throw new DocsBuildError([
      {
        severity: "error",
        code: "DOCS_SNAPSHOT_INVALID",
        message: `Docs snapshot at ${context.snapshotPath} is not valid JSON: ${
          (error as Error).message
        }`,
      },
    ]);
  }
  return host.snapshot;
}
