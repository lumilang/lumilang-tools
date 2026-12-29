/* @req WEB-90 What every LumiLang command shares: a fault the person caused ends in one line and exit 2, never a stack trace;
 * --version; a file named `-` is standard input. The commands of @lumilang/format and @lumilang/lsp import it from here. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** A fault of the command line or of a file the person named: said as `<command>: <message>`, exit 2. */
export class UsageError extends Error {}

const REASONS = { ENOENT: "no such file", EISDIR: "is a directory, not a file", EACCES: "permission denied", EPERM: "permission denied" };

/** The text of a file, or of standard input for `-`; throws a UsageError that names the file and the reason. */
export function readText(file) {
  try {
    return readFileSync(file === "-" ? 0 : file, "utf8").replace(/^\uFEFF/, "");   // a byte order mark, which many editors write, is no part of the document
  } catch (e) {
    throw new UsageError(`${file}: ${REASONS[e.code] ?? e.message}`);
  }
}

/** A JSON file the command line named (a manifest, a state): a UsageError for a file that is missing or is not JSON. */
export function readJson(file, what) {
  const text = readText(file);
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new UsageError(`${what} ${file}: not valid JSON (${e.message})`);
  }
}

/** The `version` of the package whose file `metaUrl` is (the nearest package.json above it). */
export function packageVersion(metaUrl) {
  let dir = dirname(fileURLToPath(metaUrl));
  for (let i = 0; i < 4; i++, dir = dirname(dir)) {
    try {
      return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version;
    } catch { /* one folder up */ }
  }
  return "unknown";
}

/** Runs `main(argv)` for a command: its number is the exit code; a UsageError is one line on standard error and exit 2.
 * `--version` anywhere in the arguments prints the version of the package that holds `metaUrl`. */
export async function runCli(name, metaUrl, main, argv = process.argv.slice(2)) {
  if (argv.includes("--version")) {
    console.log(`${name} ${packageVersion(metaUrl)}`);
    return;
  }
  try {
    process.exitCode = await main(argv);
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(`${name}: ${e.message}`);
    process.exitCode = 2;
  }
}

/** What a JSON syntax error says, with the line and column it is at (Node words the position differently by version). */
export function syntaxMessage(error, text) {
  const at = /position (\d+)/.exec(error.message);
  const offset = at ? Number(at[1]) : /end of JSON input/.test(error.message) ? text.length : null;
  const reason = /end of JSON input/.test(error.message) ? "the text ends before the document is complete" : error.message.replace(/ in JSON at position.*$| at position.*$/, "");
  if (offset === null) return reason;
  const before = text.slice(0, offset).split("\n");
  return `${reason}, at line ${before.length}, column ${before[before.length - 1].length + 1}`;
}
