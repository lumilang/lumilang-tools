import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The package's folder, with a slash at its end. */
export const HERE = fileURLToPath(new URL("..", import.meta.url));
const under = (path) => readdirSync(HERE + path, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? under(`${path}/${entry.name}`) : [`${path}/${entry.name}`]));
/** Every step and design under these folders, by its path in the package, sorted. */
export const files = (...folders) => folders.flatMap(under).filter((file) => !file.endsWith(".md")).sort();
export const read = (file) => JSON.parse(readFileSync(HERE + file, "utf8"));
export const hashOf = (file) => createHash("sha256").update(readFileSync(HERE + file)).digest("hex");
