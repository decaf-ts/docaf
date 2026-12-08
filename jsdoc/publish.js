/* eslint-disable @typescript-eslint/no-require-imports */
// This file is the CommonJS entry point JSDoc loads for `jsdoc -t`.
// All shim logic lives in TypeScript under src/jsdoc and is compiled to
// lib/cjs/jsdoc/index.cjs by build-scripts. This loader only locates that
// build artifact and hands it the package root so it can find bin/docaf.mjs.
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const PACKAGE_ROOT = path.resolve(__dirname, "..");
const ARTIFACT = path.join(PACKAGE_ROOT, "lib", "cjs", "jsdoc", "index.cjs");

if (!fs.existsSync(ARTIFACT)) {
  throw new Error(
    `[docaf jsdoc] compiled shim not found at ${ARTIFACT}. ` +
      "Run `npm run build` in @decaf-ts/docaf so build-scripts emits lib/cjs before using `jsdoc -t`."
  );
}

const shim = require(ARTIFACT);

if (typeof shim.setPackageRoot === "function") {
  shim.setPackageRoot(PACKAGE_ROOT);
}

module.exports = shim;
