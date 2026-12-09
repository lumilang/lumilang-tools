/* The format's data files, parsed. A bundler takes data.browser.js instead (the "browser" condition). @req WEB-15 */
// readFileSync, not a JSON import: node 18.19 (CI's pool) takes only `assert`, node 24 only `with`.
import { readFileSync } from "node:fs";

const read = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
export const lumilangSchema = read("./lumilang.schema.json");
export const libSchema = read("./library.schema.json");
export const motionData = read("./motion.json");
export const touchData = read("./touch.json");
export const routeData = read("./route.json");
export const writtenWords = read("./written-words.json");
export const kindKeys = read("./kind-keys.json");
export const globalsData = read("./globals.json");
export const mediaData = read("./media.json");
export const oldFormExceptions = read("./old-form-exceptions.json");
export const themeContract = read("./theme-contract.json");
export const contractShape = read("./contract.schema.json");
export const themeContractShape = read("./theme-contract.schema.json");
