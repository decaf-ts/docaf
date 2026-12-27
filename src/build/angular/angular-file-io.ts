import fs from "node:fs/promises";
import path from "node:path";

/**
 * @description Writes UTF-8 text content to a file, creating parent directories as needed.
 * @summary Creates the destination directory tree before writing. Used by the build target
 * facade as the default host `write` implementation.
 * @param {string} file - Destination file path.
 * @param {string} content - Text content written with UTF-8 encoding.
 * @returns {Promise<void>} Resolves once the file has been written.
 * @function writeFile
 * @category Build
 * @memberOf module:docaf.build
 */
export async function writeFile(
  file: string,
  content: string
): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, "utf8");
}

/**
 * @description Serializes a value as pretty-printed JSON and writes it to a file.
 * @summary Delegates to {@link writeFile} with two-space indentation and a trailing newline.
 * Used by the build target facade as the default host `writeJson` implementation.
 * @param {string} file - Destination file path.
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
