/* The icon tool for Node: the built bundle (npm run build), or the one LUMILANG_ICONS_BUNDLE names.
 * Everything in it is the bundle's own export, so what a page, a worker and this process draw is the same bytes. @req UI-63 */
import { existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";

const file = process.env.LUMILANG_ICONS_BUNDLE ? resolve(process.env.LUMILANG_ICONS_BUNDLE) : fileURLToPath(new URL("./dist/lumilang-icons.mjs", import.meta.url));
if (!existsSync(file)) throw new Error(`no icon bundle at ${file}: run npm run build -w packages/lumilang-icons (it fetches the pinned Material Design Icons)`);

const bundle = await import(pathToFileURL(file).href);
export const { iconA8, iconShape, nearest, names, has, outline, version, rasterise, pathData, base64, UnknownIconError, TOOL_VERSION, MAX_PX } = bundle;
export default bundle.default;
export { vectorIcons, iconNode, isNativeSize, sidePx, NATIVE_PX } from "./vector.js";
