// @req HW-40. TFT_eSPI's User_Setup.h: the #define lines that are not commented out.
import { Builder } from "../board.js";
import { applyDefines } from "./defines.js";

export function detect(text) {
  return /^\s*#define\s+(TFT_(MOSI|SCLK|DC|CS|WIDTH)|\w+_DRIVER)\b/m.test(text) && !/lgfx::/.test(text);
}

/** #define NAME VALUE → Map(name → {value, path}), comments stripped; a bare #define is "1". */
export function defines(text) {
  const out = new Map();
  const src = text.replace(/\/\*[\s\S]*?\*\//g, "");
  let depth = 0, off = 0; // inside #if 0 ... #endif nothing counts
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (/^#\s*if/.test(line)) { depth++; if (/^#\s*if\s+0\b/.test(line) && !off) off = depth; continue; }
    if (/^#\s*endif/.test(line)) { if (off === depth) off = 0; depth--; continue; }
    if (off) continue;
    const m = /^#\s*define\s+(\w+)(?:\s+(.+))?$/.exec(line);
    if (m) out.set(m[1], { value: (m[2] ?? "1").trim(), path: m[1] });
  }
  return out;
}

/** @param {string} text @param {import("../index.js").ImportOptions} [opts] */
export function importTftEspi(text, opts = {}) {
  const B = new Builder("tft_espi", opts);
  const d = defines(text);
  if (/#\s*include\s*<User_Setups\//.test(text)) B.warn("setup-include", "This file only selects another setup file: it states no pins itself.", "Import the User_Setup file it includes.");
  for (const [k, e] of d) if (/^(D\d|PIN_D\d)/.test(e.value)) { B.warn("esp8266-pin", `${k} is ${e.value}, an ESP8266 pin name: it is left unknown.`, "Import the setup written for the ESP32 board.", k); d.set(k, { ...e, value: "unknown" }); }
  const info = d.get("USER_SETUP_INFO");
  if (info && info.value.replace(/"/g, "") !== "User_Setup") B.hint.model = info.value.replace(/"/g, "");
  applyDefines(B, d);
  return B.finish(text);
}
