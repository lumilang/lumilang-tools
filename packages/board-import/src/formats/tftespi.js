// @req HW-40. TFT_eSPI's User_Setup.h: the #define lines that are not commented out, one #if branch at a time.
import { Builder, chipName } from "../board.js";
import { importBranches } from "./branches.js";
import { applyDefines } from "./defines.js";

export function detect(text) {
  return /^\s*#define\s+(TFT_(MOSI|SCLK|DC|CS|WIDTH)|\w+_DRIVER)\b/m.test(text) && !/lgfx::/.test(text);
}

/** #define NAME VALUE → Map(name → {value, path}) of one reading of the header; a bare #define is "1". */
export function defines(text) {
  const out = new Map();
  for (const line of text.split("\n")) {
    const m = /^\s*#\s*(define|undef)\s+(\w+)(?:\s+(.+))?$/.exec(line.trimEnd());
    if (m?.[1] === "undef") out.delete(m[2]);
    else if (m) out.set(m[2], { value: (m[3] ?? "1").trim(), path: m[2] });
  }
  return out;
}

/** @param {string} text @param {import("../index.js").ImportOptions} [opts] */
export function importTftEspi(text, opts = {}) {
  return importBranches(text, chipName(opts.chip), (branch) => importOne(text, branch, opts));
}

function importOne(text, branch, opts) {
  const B = new Builder("tft_espi", opts);
  const d = defines(branch);
  if (/#\s*include\s*<User_Setups\//.test(text)) B.warn("setup-include", "This file only selects another setup file: it states no pins itself.", "Import the User_Setup file it includes.");
  for (const [k, e] of d) if (/^(D\d|PIN_D\d)/.test(e.value)) { B.warn("esp8266-pin", `${k} is ${e.value}, an ESP8266 pin name: it is left unknown.`, "Import the setup written for the ESP32 board.", k); d.set(k, { ...e, value: "unknown" }); }
  const info = d.get("USER_SETUP_INFO");
  if (info && info.value.replace(/"/g, "") !== "User_Setup") B.hint.model = info.value.replace(/"/g, "");
  applyDefines(B, d);
  return B.finish(text);
}
