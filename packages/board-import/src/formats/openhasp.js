// @req HW-40. openHASP's user_setups/*.ini: a PlatformIO environment whose build_flags carry TFT_eSPI-style macros.
import { Builder } from "../board.js";
import { applyDefines } from "./defines.js";

export function detect(text) {
  return /^\s*\[(env:)?[^\]]+\]/m.test(text) && /^\s*-D\s*(TFT_|TOUCH_DRIVER|HASP_)/m.test(text);
}

/** PlatformIO INI → {section: {key: value}}; indented lines continue the previous key; ; starts a comment. */
export function parseIni(text) {
  /** @type {Record<string, Record<string, string>>} */
  const out = {};
  let sec = null, key = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s);.*$/, "").replace(/\s+$/, "");
    if (!line.trim()) continue;
    const s = /^\[([^\]]+)\]$/.exec(line.trim());
    if (s && !/^\s/.test(raw)) { sec = s[1]; out[sec] ??= {}; key = null; continue; }
    if (!sec) continue;
    const kv = /^([\w.\-]+)\s*=\s*(.*)$/.exec(line);
    if (kv && !/^\s/.test(line)) { key = kv[1]; out[sec][key] = kv[2]; continue; }
    if (key) out[sec][key] += "\n" + line.trim();
  }
  return out;
}

/** @param {string} text @param {import("../index.js").ImportOptions} [opts] */
export function importOpenHasp(text, opts = {}) {
  const B = new Builder("openhasp", opts);
  const ini = parseIni(text);
  const envs = Object.keys(ini).filter((s) => s.startsWith("env:"));
    const chain = (s, seen = new Set()) => {
    if (seen.has(s)) return [];
    seen.add(s);
    const ext = (ini[s]?.extends || "").split(",").map((x) => x.trim()).filter(Boolean);
    return [s, ...ext.flatMap((e) => chain(e, seen))];
  };
  // What an environment neither states nor extends comes from the shared [env] section.
  const lookup = (s, k) => { for (const c of [...chain(s), "env"]) if (ini[c]?.[k] !== undefined) return ini[c][k]; return undefined; };
  const missing = new Set();
  const expand = (v, depth = 0) => v.replace(/\$\{([\w\-:]+)\.([\w.\-]+)\}/g, (_, s, k) => {
    const got = ini[s] ? lookup(s, k) : undefined;
    if (got === undefined || depth > 8) { missing.add(`${s}.${k}`); return ""; }
    return expand(got, depth + 1);
  });
  // The environment to read: the one asked for, else the first that states a display, else the first.
  const shows = (s) => /-D\s*(TFT_(MOSI|SCLK|DC|CS|WIDTH|D0|WR|DE)|(?!TOUCH_)\w+_DRIVER)\b/.test(expand(lookup(s, "build_flags") || ""));
  const env = opts.env ? (ini[opts.env] ? opts.env : `env:${opts.env}`) : envs.find(shows) || envs[0];
  missing.clear();
  if (!ini[env]) { B.warn("env-missing", `This file has no [${opts.env || "env:..."}] section: there is nothing to import.`, "Paste the file that defines the environment."); return B.finish(text); }
  if (envs.length > 1) B.warn("env-choice", `The file has ${envs.length} environments: ${env.slice(4)} was imported.`, `Choose one of ${envs.map((e) => e.slice(4)).join(", ")}.`);

  const flags = expand(lookup(env, "build_flags") || "");
  const d = new Map();
  for (const m of flags.matchAll(/-D\s*(\w+)(?:=("[^"]*"|\S+))?/g)) d.set(m[1], { value: m[2] ?? "1", path: `${env}.build_flags.${m[1]}` });
  if (missing.size) B.warn("ini-include", `Some build flags come from openHASP's platformio.ini (${[...missing].join(", ")}): those were not read.`, "Check the pins against the board's own documentation.");

  const chainNames = chain(env).join(" ");
  const board = lookup(env, "board");
  const chipSrc = /esp32s3|esp32-s3/i.test(chainNames + " " + board) ? "esp32s3" : /esp32s2/i.test(chainNames + " " + board) ? "esp32s2" : board;
  if (chipSrc) B.setChip(chipSrc, `${env}.board`);
  if (/qio_opi|opi_opi/.test(lookup(env, "board_build.arduino.memory_type") || "")) B.set("mcu.psram_mode", "oct", `${env}.board_build.arduino.memory_type`);
  if (/ps_ram\}/.test(lookup(env, "build_flags") || "") || /\$\{\w+\.ps_ram\}/.test(text)) B.uncertain("mcu.psram_mb", "the env asks for PSRAM; its size is not stated");
  const fl = /flash_(\d+)mb/i.exec(chainNames);
  if (fl) B.set("mcu.flash_mb", Number(fl[1]), `${env}.extends`);
  applyDefines(B, d, { openhasp: [...d.keys()].some((k) => k === "TOUCH_DRIVER" || k.startsWith("HASP_")) });
  return B.finish(text);
}
