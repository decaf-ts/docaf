#!/usr/bin/env node
/**
 * Direct `docaf` executable.
 *
 * The package is also discovered as a `@decaf-ts/cli` cli-module and exposed
 * as `decaf docs`. This wrapper exposes the same command group under its own
 * `docaf` binary so a project can run `docaf build ...` without installing the
 * public decaf CLI.
 */
import { createDocsCommand } from "../lib/esm/cli/command.js";

const program = createDocsCommand();
program.name("docaf");
program.description(
  "Generate Decaf documentation (extract, publish, snapshot and build targets)"
);

program.parseAsync(process.argv).catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`docaf failed: ${message}`);
  process.exitCode = 1;
});
