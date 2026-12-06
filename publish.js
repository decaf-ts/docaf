import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const shim = require("./jsdoc/publish.js");

export const publish = shim.publish;
export default { publish };
