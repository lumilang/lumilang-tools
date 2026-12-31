// @req HW-40. A board described in another project's format, as a boards/*.yml board: pure functions, no I/O,
// the same in the browser (the flashing page's import form) and in node (bin/board-import.js).
import { stringify } from "yaml";
import { importEsphome, detect as isEsphome } from "./formats/esphome.js";
import { importOpenHasp, parseIni, detect as isOpenHasp } from "./formats/openhasp.js";
import { importTftEspi, detect as isTftEspi } from "./formats/tftespi.js";
import { importLovyanGfx, detect as isLovyanGfx } from "./formats/lovyangfx.js";
import { importPlatformIo, detect as isPlatformIo } from "./formats/platformio.js";
import { importTasmota, detect as isTasmota } from "./formats/tasmota.js";

export { VERSION, IMPORTER, driverFor } from "./board.js";
export { judgePin, pinReserved, reservedTable } from "./safety.js";
export { redact, redactDeep } from "./redact.js";
export { sha256 } from "./sha256.js";

/**
 * @typedef {object} ImportOptions
 * @property {"esphome"|"openhasp"|"tft_espi"|"lovyangfx"|"platformio"|"tasmota"} [format]  skip detection
 * @property {string} [chip]  the chip the device reported (wins over the source): "ESP32-S3", "esp32s3"...
 * @property {number} [pkgVer]  the ESP32 package version from efuse (2 D2WD, 4 PICO-D4 keep flash on 16/17)
 * @property {boolean} [uartConsole]  the console runs over a UART bridge, so native-USB pins may be driven
 * @property {string} [id]  the board id to write; else one is made from the source's name
 * @property {string} [env]  openHASP: which [env:...] to import
 * @property {boolean} [startUp]  the caller can send a screen's start-up table from the board service: the screen is accepted and `board.panel.start_up` names its table
 * @property {number} [display]  ESPHome: which display: entry to import
 */

/**
 * @typedef {object} ImportResult
 * @property {boolean} ok  true when a setup line could be made from `board`
 * @property {string|null} format
 * @property {object|null} board  a boards/*.yml board, `unverified: true` throughout
 * @property {{path: string, value: string, why: string}[]} unmapped  display facts the source states that the board does not carry (values redacted)
 * @property {{path: string, why: string}[]} uncertain  board fields that are a default or an inference, not a statement
 * @property {{code: string, message: string, fix: string, path?: string}[]} warnings  held to lumilang-tools/MESSAGES.md
 * @property {{path: string, board_path: string, role: string, gpio: number, why: string}[]} refused  pins the chip keeps; written as "unknown"
 * @property {{code: string, message: string, fix: string, what?: string}[]} errors  why `ok` is false; `what` is the pin, chip, bus or names it is about
 * @property {Record<string, string>} hint  the name/model/vendor the source states, for matching a known board
 * @property {{format: string|null, format_version: string|null, importer: string, input_sha256: string, mapped: string[], unmapped: string[], ignored: string[]}} provenance
 */

export const FORMATS = {
  esphome: { name: "ESPHome YAML", import: importEsphome, detect: isEsphome },
  openhasp: { name: "openHASP user_setup .ini", import: importOpenHasp, detect: isOpenHasp },
  platformio: { name: "PlatformIO board JSON", import: importPlatformIo, detect: isPlatformIo },
  tasmota: { name: "Tasmota uDisplay descriptor", import: importTasmota, detect: isTasmota },
  lovyangfx: { name: "LovyanGFX LGFX class", import: importLovyanGfx, detect: isLovyanGfx },
  tft_espi: { name: "TFT_eSPI User_Setup.h", import: importTftEspi, detect: isTftEspi },
};

/** The format a text is in, or null. Order matters: an openHASP .ini also matches looser tests. */
export function detectFormat(text) {
  for (const k of ["platformio", "tasmota", "openhasp", "lovyangfx", "tft_espi", "esphome"]) if (FORMATS[k].detect(text)) return k;
  return null;
}

/** @param {string} text @param {ImportOptions} [opts] @returns {ImportResult} */
export function importBoard(text, opts = {}) {
  if (typeof text !== "string") throw new TypeError("importBoard: text must be a string");
  const format = opts.format || detectFormat(text);
  if (!format || !FORMATS[format]) {
    return { ok: false, format: null, board: null, unmapped: [], uncertain: [], warnings: [], refused: [], errors: [{ code: "format-unknown", message: format ? `There is no ${format} importer.` : "This text is not a board config this importer reads.", fix: "Paste an ESPHome, openHASP, TFT_eSPI, LovyanGFX, PlatformIO or Tasmota config." }], hint: {}, provenance: { format: null, format_version: null, importer: "", input_sha256: "", mapped: [], unmapped: [], ignored: [] } };
  }
  return FORMATS[format].import(text, opts);
}

/**
 * The boards a PlatformIO or openHASP file holds, one entry per different display wiring, in the file's order; empty when
 * there is nothing to choose. Environments without a display, or for a chip the firmware does not run on, are left out,
 * and so are those that name another chip than `opts.chip` while others fit it.
 * @param {string} text @param {ImportOptions} [opts]
 * @returns {{env: string, names: string[], ok: boolean, controller: string|null, width: number|null, height: number|null}[]}
 */
export function boardChoices(text, opts = {}) {
  if ((opts.format || detectFormat(text)) !== "openhasp") return [];
  const names = Object.keys(parseIni(text)).filter((s) => s.startsWith("env:")).map((s) => s.slice(4));
  if (names.length < 2) return [];
  const read = names.map((env) => ({ env, result: importBoard(text, { ...opts, env }) }))
    .filter(({ result }) => !result.errors.some((e) => e.code === "no-bus" || e.code === "not-esp32"));
  const fits = read.filter(({ result }) => !result.warnings.some((w) => w.code === "chip-mismatch"));
  const groups = new Map();
  for (const { env, result } of fits.length ? fits : read) {
    const { panel, touch } = /** @type {any} */ (result.board), key = JSON.stringify([panel, touch]);
    if (!groups.has(key)) groups.set(key, { env, names: [], ok: result.ok, controller: panel.controller ?? null, width: panel.width ?? null, height: panel.height ?? null });
    groups.get(key).names.push(env);
  }
  return groups.size > 1 ? [...groups.values()] : [];
}

/** A board as boards/*.yml text, YAML 1.1-safe for PyYAML (tools/boardgen.py), pin lists on one line. */
export function toBoardYaml(board, header = []) {
  const flow = new Set(["data", "init_spi", "rotation"]);
  const text = stringify(board, { version: "1.1", lineWidth: 0 });
  // yaml has no per-key flow style in stringify; fold the short blocks the way the board files write them.
  const lines = text.split("\n"), out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)(\w+):$/.exec(lines[i]);
    if (m && flow.has(m[2])) {
      const ind = m[1].length, items = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        const l = lines[j], li = l.length - l.trimStart().length;
        if (li <= ind) break;
        items.push(l.trim());
      }
      const seq = items.every((x) => x.startsWith("- "));
      out.push(`${m[1]}${m[2]}: ${seq ? `[${items.map((x) => x.slice(2)).join(", ")}]` : `{${items.join(", ")}}`}`);
      i = j - 1;
      continue;
    }
    out.push(lines[i]);
  }
  return [...header.map((h) => `# ${h}`), ...out].join("\n");
}
