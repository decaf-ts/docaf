import fs from "node:fs/promises";
import path from "node:path";
import {
  docsLayoutPayloadFile,
  layoutPayloadScript,
} from "../../runtime/layout-payload";
import type { AngularBuildHost } from "./angular-build-host";

/**
 * @description Writes UTF-8 text content to a file, creating parent directories as needed.
 * @summary Ensures the destination directory tree exists before writing. Used for generated
 * Angular scaffold sources and small data scripts.
 * @param {string} file - Absolute destination file path.
 * @param {string} content - Text content written with UTF-8 encoding.
 * @returns {Promise<void>} Resolves once the file has been written.
 * @function writeFile
 * @category Build
 * @memberOf module:docaf.build
 */
export async function writeFile(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, "utf8");
}

/**
 * @description Serializes a value as pretty-printed JSON and writes it to a file.
 * @summary Delegates to {@link writeFile} with two-space indentation and a trailing newline.
 * @param {string} file - Absolute destination file path.
 * @param {unknown} value - Value to serialize as JSON.
 * @returns {Promise<void>} Resolves once the file has been written.
 * @function writeJsonFile
 * @category Build
 * @memberOf module:docaf.build
 */
export async function writeJsonFile(
  file: string,
  value: unknown
): Promise<void> {
  await writeFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * @description Writes a classic data script that assigns a JSON value to a global variable.
 * @summary Emits `globalThis.<globalName> = JSON.parse(<json>)` so the generated site can load
 * the payload with a plain `<script>` tag over `file://`, where `fetch` is unavailable. A
 * missing value is written as `null`.
 * @param {string} file - Absolute destination file path.
 * @param {string} globalName - Name of the global property to assign.
 * @param {unknown} value - Value to serialize and expose.
 * @returns {Promise<void>} Resolves once the script has been written.
 * @function writeDataScriptFile
 * @category Build
 * @memberOf module:docaf.build
 */
export async function writeDataScriptFile(
  file: string,
  globalName: string,
  value: unknown
): Promise<void> {
  await writeFile(
    file,
    `globalThis.${globalName} = JSON.parse(${JSON.stringify(
      JSON.stringify(value ?? null)
    )});\n`
  );
}

/**
 * @description Emits the compact page-index and search payloads.
 * @summary Writes `assets/docs/pages.js` (page links + metadata only) and
 * `assets/docs/search.js` (the separate search index) for the static site and
 * the bulk-hydrating runtime. Neither payload contains the full doclet/table
 * snapshot. Returns without writing when the host has no snapshot loaded.
 * @param {AngularBuildHost} host - Build host providing the loaded snapshot.
 * @param {string} appDir - Root of the scaffolded Angular application.
 * @returns {Promise<void>} resolves when both payloads are written.
 * @function writePageIndexData
 * @category Build
 * @memberOf module:docaf.build
 */
export async function writePageIndexData(
  host: AngularBuildHost,
  appDir: string
): Promise<void> {
  const snapshot = host.snapshot;
  if (!snapshot) return;
  const { buildPageIndex, buildSearchIndex } =
    await import("../StaticSiteRenderer");
  const docsAssets = path.join(appDir, "public", "assets", "docs");
  await writeDataScriptFile(
    path.join(docsAssets, "pages.js"),
    "__DOCAF_PAGES_INDEX__",
    buildPageIndex(snapshot)
  );
  await writeDataScriptFile(
    path.join(docsAssets, "search.js"),
    "__DOCAF_SEARCH_INDEX__",
    buildSearchIndex(snapshot)
  );
}

/**
 * @description Writes the compact per-route layout payload scripts.
 * @summary Emits one `assets/docs/layouts/<key>.js` classic data script per
 * non-empty payload so the runtime can resolve a route's layout with a script
 * tag instead of a network fetch. Empty payloads are skipped.
 * @param {AngularBuildHost} host - Build host used to write the payload scripts.
 * @param {string} distDir - the built browser output directory.
 * @param {Array<{ route: string; payload: unknown }>} payloads - per-route payloads.
 * @returns {Promise<void>} resolves when every payload script is written.
 * @function writeLayoutPayloads
 * @category Build
 * @memberOf module:docaf.build
 */
export async function writeLayoutPayloads(
  host: AngularBuildHost,
  distDir: string,
  payloads: Array<{ route: string; payload: unknown }>
): Promise<void> {
  for (const { route, payload } of payloads) {
    if (!payload) continue;
    const file = path.join(distDir, docsLayoutPayloadFile(route));
    await host.write(
      file,
      layoutPayloadScript(payload as Parameters<typeof layoutPayloadScript>[0])
    );
  }
}
