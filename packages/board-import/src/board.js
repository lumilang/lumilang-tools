// @req HW-40. One board under construction: every value an importer sets names the source field it came from,
// so what was mapped, what was not and what was refused are facts of the result rather than of a log.
import { AS_ILI9341, CONTROLLERS, DRIVERS, SPI_TOUCH, TOUCH } from "./drivers.js";
import { judgePin } from "./safety.js";
import { redact } from "./redact.js";
import { sha256 } from "./sha256.js";
import { MX, MY, MV, BGR } from "./library-defaults.js";

export const VERSION = "0.1.0";
export const IMPORTER = `@lumilang/board-import@${VERSION}`;

/** Pin roles per bus, as boards/*.yml names them (tools/boardgen.py BUS_PINS). */
export const BUS_ROLES = {
  spi: ["sck", "mosi", "miso", "cs", "dc", "rst", "backlight", "busy"],
  i80: ["wr", "rd", "dc", "cs", "rst", "backlight"],
  rgb: ["de", "vsync", "hsync", "pclk", "backlight", "rst"],
  qspi: ["sck", "d0", "d1", "d2", "d3", "cs", "rst", "backlight"],
  mipi_dsi: ["rst", "backlight"],
};
/** The roles a bus cannot work without. */
const REQUIRED = { spi: ["sck", "mosi", "dc"], i80: ["wr", "dc"], rgb: ["de", "vsync", "hsync", "pclk"], qspi: ["sck", "d0", "d1", "d2", "d3", "cs"], mipi_dsi: [] };
/** Roles the chip only reads: an input-only pad may serve them. */
const INPUT_ROLES = new Set(["miso", "busy", "int"]);

/**
 * What the panel firmware does with a controller's name on a bus, as board_io_lcd_choice decides it: "own" starts its driver,
 * "ili9341" starts the ILI9341's instead, "refused" starts nothing. An RGB panel scans without a controller.
 * @returns {{how: "own"|"ili9341"|"refused", buses?: string[]}}
 */
export function driverFor(controller, bus) {
  if (bus === "rgb" || bus === "mipi_dsi") return { how: "own" };
  const name = String(controller || "").toLowerCase();
  const kinds = [...new Set(CONTROLLERS.filter(([part]) => name.includes(part.toLowerCase())).map(([, kind]) => kind))];
  const lent = DRIVERS.ILI9341.includes(bus) ? "ili9341" : "refused";
  if (kinds.length > 1 || !name) return { how: lent };
  const buses = DRIVERS[kinds[0]];
  if (buses) return { how: buses.includes(bus) || (bus === "spi" && buses.includes("epd")) ? "own" : "refused", buses };
  return { how: AS_ILI9341.some((part) => name.includes(part.toLowerCase())) ? lent : "refused" };
}
const touchFamily = (controller) => TOUCH.find((t) => t.tokens.some((token) => String(controller).toLowerCase().includes(token)));

const ROUND = /^(GC9A01|GC9D01|ST77916|CO5300|SH8601R)/i;

/**
 * A GPIO from any source spelling: 38, "38", "GPIO38", "GPIO_NUM_38", {number: 38}. -1, NC and GPIO_NUM_NC are "none";
 * an IO-expander line or a name we cannot resolve is null (the caller records why).
 * @returns {number|"none"|null}
 */
export function gpio(v) {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const expander = Object.keys(v).find((k) => !["number", "inverted", "mode", "ignore_strapping_warning", "allow_other_uses", "drive_strength", "id"].includes(k));
    if (expander) return null;
    return gpio(v.number);
  }
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 ? v : v === -1 ? "none" : null;
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/^\((.*)\)$/, "$1");
  if (/^(-1|NC|GPIO_NUM_NC|none|NOT_USED|-)$/i.test(s)) return "none";
  const m = /^(?:GPIO_NUM_|GPIO|IO|P)?(\d{1,2})$/i.exec(s);
  return m ? Number(m[1]) : null;
}

/** "12MHz", "12.5MHz", "40000000", 40e6, "(12.5*1000000)", "400kHz" → Hz, else null. */
export function hz(v, unitIfBare = 1) {
  if (typeof v === "number") return Math.round(v * unitIfBare);
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, "");
  let m = /^\(?([\d.]+(?:\*(?:\d+|1e6))+)\)?$/.exec(s);
  if (m) return Math.round(m[1].split("*").reduce((a, x) => a * Number(x), 1));
  m = /^([\d.]+)(MHz|kHz|Hz)?L?$/i.exec(s);
  if (!m) return null;
  const mult = { mhz: 1e6, khz: 1e3, hz: 1 }[(m[2] || "").toLowerCase()] ?? unitIfBare;
  return Math.round(Number(m[1]) * mult);
}

/** A controller name as board files spell it: upper case, vendor suffixes that do not change the driver dropped. */
export function controllerName(s) {
  if (!s) return null;
  let c = String(s).trim().toUpperCase().replace(/^(PANEL_|LGFX::PANEL_)/, "");
  c = c.replace(/_2$/, "").replace(/^ILI9341_.*$/, "ILI9341").replace(/^GC9A01A?$/, "GC9A01").replace(/^ST7789V\d?$/, "ST7789")
    .replace(/^ST7701_.*$/, "ST7701");   // LovyanGFX's class for one ST7701 board
  return c;
}

const TOUCH_BY_ADDR = { 0x5d: "GT911", 0x14: "GT911", 0x15: "CST816", 0x38: "FT5x06" };
export function touchByAddr(addr) {
  return TOUCH_BY_ADDR[addr] || null;
}

/** Wirings no GPIO of which lights the screen: the maker put its supply or its light on a second chip. Known by their pins, so a file that never says it is caught too. */
const FED = [
  { bus: "spi", pins: { sck: 18, mosi: 23, cs: 5, dc: 15 }, sure: (p, text) => p.pins.miso === 38 || /core[-_ ]?2\b/i.test(text), supply: "M5Stack Core2 or Tough" },
  { bus: "rgb", pins: { de: 5, vsync: 3, hsync: 46, pclk: 7 }, sure: () => true },   // Waveshare ESP32-S3-Touch-LCD 4.3, 5 and 7
];

export class Builder {
  /** @param {string} format @param {import("./index.js").ImportOptions} opts */
  constructor(format, opts = {}) {
    this.format = format;
    this.opts = opts;
    this.formatVersion = null;
    /** @type {any} */
    this.b = { panel: { pins: {}, timing: {} }, touch: { pins: {} }, mcu: {} };
    this.chip = null;
    this.chipFrom = null;
    this.hint = {};
    this.mappedPaths = new Set();
    /** @type {{path: string, value: string, why: string}[]} */
    this.unmappedList = [];
    /** @type {{path: string, why: string}[]} */
    this.uncertainList = [];
    /** @type {{code: string, message: string, fix: string, path?: string}[]} */
    this.warningList = [];
    /** @type {{path: string, board_path: string, role: string, gpio: number, why: string}[]} */
    this.refusedList = [];
    this.ignoredList = [];
    /** @type {string|null} the chip the file is written for, when the panel firmware does not run on it: "ESP8266" */
    this.otherChip = null;
    /** The board named in the file whose screen a power chip supplies. @type {string|null} */
    this.supply = null;
    /** ESPHome's name of a board whose screen its own table sets up, where this import does not know what that does. @type {string|null} */
    this.preset = null;
    /** The start-up table the board service holds for this screen, by name. @type {string|null} */
    this.startUp = null;
    /** Set when the file starts an RGB screen with steps of its own and names no chip. */
    this.ownSteps = false;
    /** Set when the screen has an enable pin, which board files do not carry. */
    this.enable = false;
    /** @type {string[]} the panel pins the file puts on an IO expander */
    this.behind = [];
    /** source path per board path, for refusals and conflicts */
    this.from = {};
  }

  mapped(path) { if (path) this.mappedPaths.add(path); }
  unmapped(path, value, why) { this.unmappedList.push({ path, value: value === undefined ? "" : redact(value, path.split(".").pop()), why }); }
  uncertain(path, why) { this.uncertainList.push({ path, why }); }
  /** A message held to lumilang-tools/MESSAGES.md: what and why in `message`, one action in `fix`. */
  warn(code, message, fix, path) { this.warningList.push(path ? { code, message, fix, path } : { code, message, fix }); }
  ignore(path) { this.ignoredList.push(path); }

  setChip(name, path) {
    const c = chipName(name);
    if (otherChip(name)) this.otherChip = otherChip(name);
    if (!c) { this.unmapped(path, name, "not a chip this importer knows"); return; }
    this.chip = c;
    this.chipFrom = path;
    this.b.mcu.chip = c;
    this.mapped(path);
  }

  /** Set board path `where` (dotted, under the board) from source `path`. */
  set(where, value, path) {
    if (value === undefined || value === null) return;
    const keys = where.split(".");
    let o = this.b;
    for (const k of keys.slice(0, -1)) o = o[k] ??= {};
    o[keys.at(-1)] = value;
    this.from[where] = path;
    this.mapped(path);
  }

  /** What the library drives where the source says nothing: rotation and colour order from a MADCTL byte, inversion, size. */
  /** @param {{mad?: number, bgr?: boolean|null, invert?: boolean, size?: number[]}} drives @param {string} library @param {{turned?: boolean}} [how] */
  libraryDefaults({ mad, bgr = mad === undefined ? undefined : !!(mad & BGR), invert, size }, library, { turned = false } = {}) {
    const p = this.b.panel;
    const put = (key, value, what) => {
      if (value === undefined || p[key] !== undefined) return;
      p[key] = value;
      this.uncertain(`panel.${key}`, `not stated; ${library} ${what}`);
    };
    if (size) { put("width", size[turned ? 1 : 0] || undefined, "default size"); put("height", size[turned ? 0 : 1] || undefined, "default size"); }
    put("invert", invert, "default");
    put("rgb_order", bgr === undefined || bgr === null ? undefined : bgr ? "bgr" : "rgb", "default");
    if (mad !== undefined) {
      const rot = { ...(mad & MV ? { swap_xy: true } : {}), ...(mad & MX ? { mirror_x: true } : {}), ...(mad & MY ? { mirror_y: true } : {}) };
      if (Object.keys(rot).length) put("rotation", rot, "rotation 0");
    }
  }

  /** A pin of the panel ("panel.pins.cs"), the init bus ("panel.pins.init_spi.cs") or the touch ("touch.pins.sda"). */
  pin(where, raw, path) {
    if (raw === undefined) return;
    const g = gpio(raw);
    if (g === null) {
      this.set(where, "unknown", path);
      this.unmapped(path, raw, "not a native GPIO (an IO-expander line or an unresolved name)");
      if (typeof raw === "object" && /^panel\.pins\.(rst|backlight)$/.test(where)) this.behind.push(where.split(".")[2]);
      return;
    }
    this.set(where, g, path);
    if (raw && typeof raw === "object" && raw.inverted && where.endsWith(".backlight")) this.set(where.replace(/backlight$/, "backlight_active"), "low", path);
  }

  /** The RGB data bus D0..D15 in esp_lcd order, from colour groups and the source's own MADCTL colour order. */
  rgbData(r, g, b, { d0 = "b", bgr = false } = {}, path) {
    // A source that tells the controller BGR swaps R and B in what it sends; panel/main's ST7701 init sends no
    // MADCTL (RGB), so the same glass needs the groups swapped back here.
    const lowIsBlue = (d0 === "b") !== bgr;
    const data = lowIsBlue ? [...b, ...g, ...r] : [...r, ...g, ...b];
    if (bgr) this.uncertain("panel.pins.data", "the source sets BGR in the controller; R and B groups swapped to suit an RGB init");
    this.set("panel.pins.data", data.map((x) => gpio(x) ?? "unknown"), path);
  }

  /** The finished result. @param {string} input the source text, hashed and never kept */
  finish(input) {
    const b = this.b, p = b.panel, o = this.opts, errors = [];
    /** `what`: the pin, chip or bus it is about, for a page that says it in its own language. */
    const err = (code, message, fix, what) => errors.push({ code, message, fix, ...(what === undefined ? {} : { what: String(what) }) });
    // Chip: the caller's word (the page has read the silicon) over the source's over an inference.
    if (o.chip) {
      const c = chipName(o.chip);
      if (c && this.chip && c !== this.chip) this.warn("chip-mismatch", `The file says ${this.chip} and the device is an ${c}: the device was used.`, "Check this file was written for this board.");
      if (c) { this.chip = c; b.mcu.chip = c; }
    }
    if (!this.chip && p.interface === "rgb") {
      this.chip = "ESP32-S3"; b.mcu.chip = "ESP32-S3";
      this.uncertain("mcu.chip", "inferred: only the ESP32-S3 has an RGB LCD peripheral here");
    }
    if (!this.chip) this.warn("chip-unknown", "The file does not say which ESP32: pins any ESP32 reserves were refused.", "Connect the board so its chip is read.");

    if (Array.isArray(p.pins.data)) p.pins.data = Array.from(p.pins.data, (x) => x ?? "unknown");
    this.judgePins(this.chip);
    const fed = typeof p.pins.backlight === "number" ? null : FED.find((f) => f.bus === p.interface && Object.entries(f.pins).every(([k, v]) => p.pins[k] === v) && f.sure(p, input));
    if (fed?.supply) this.supply ??= fed.supply;
    else if (fed && !this.behind.includes("backlight")) this.behind.push("backlight");
    this.finishShape();
    this.finishTouch();
    // What neither the file nor its library settles is said too, never left to look certain: the picture test decides it.
    if (["spi", "qspi", "i80"].includes(p.interface)) for (const key of ["invert", "rgb_order", "rotation"])
      if (!this.from[`panel.${key}`] && !this.uncertainList.some((u) => u.path === `panel.${key}`)) this.uncertain(`panel.${key}`, "not stated; the picture test settles it");
    if (p.interface === "rgb" && /^ST7701/i.test(p.controller || "")) this.uncertain("panel.start_up", "the ST7701 is started with the panel firmware's own values, not with the file's");
    if (this.otherChip) err("not-esp32", `This config is for the ${this.otherChip}, which the panel firmware does not run on: its pins are another chip's.`, "Import a config for an ESP32 board.", this.otherChip);
    if (this.supply) err("power-chip", `The ${this.supply}'s screen gets its power from a chip this import cannot switch on: it would stay dark.`, "Choose the board on this page, if it is listed.", this.supply);
    if (this.preset) err("preset-unknown", `ESPHome sets up the ${this.preset} from a table of its own, and this file does not hold those steps: the screen could stay dark.`, "Choose the board on this page, if it is listed.", this.preset);
    if (this.ownSteps) err("own-start-up", "The file starts this screen with steps of its own, which this import does not carry: it would stay dark.", "Choose the board on this page, if it is listed.");
    if (this.enable) err("enable-pin", "This screen needs an enable pin switched on, which this import does not do: it would stay dark.", "Choose the board on this page, if it is listed.");
    for (const role of this.behind) err("expander-pin", `The screen's ${role === "rst" ? "reset" : "backlight"} hangs on an extra chip this import cannot switch: it could stay dark.`, "Choose the board on this page, if it is listed.", role);
    if (!p.interface) err("no-bus", "The file names no display bus: there is no panel to configure.", "Import the config that drives the screen.");
    else if (!BUS_ROLES[p.interface]) err("bus-unsupported", `The panel firmware cannot drive a ${p.interface} display.`, "Use a board with an SPI, parallel or RGB panel.", p.interface);
    else {
      for (const r of REQUIRED[p.interface]) if (typeof p.pins[r] !== "number") err("pin-missing", `The ${r} pin is ${p.pins[r] ?? "not stated"}: a ${p.interface} display cannot run without it.`, `Add the ${r} pin from the board's documentation.`, r);
      if (p.interface === "rgb" && (!Array.isArray(p.pins.data) || p.pins.data.length !== 16 || p.pins.data.some((x) => typeof x !== "number"))) err("data-missing", "Some of the 16 data pins are unknown: an RGB display needs all of them.", "Add the missing data pins.");
      if (p.interface === "i80" && (!Array.isArray(p.pins.data) || ![8, 16].includes(p.pins.data.length) || p.pins.data.some((x) => typeof x !== "number"))) err("data-missing", "The parallel data pins are incomplete: the display needs 8 or 16.", "Add the missing data pins.");
      if (p.interface === "rgb" && typeof p.timing.pclk_hz !== "number") err("pclk-missing", "No pixel clock is stated: an RGB display cannot scan without one.", "Add the pixel clock from the panel's documentation.");
      if (p.interface === "rgb" && /^ST7701/i.test(p.controller || "")) {
        const s = p.pins.init_spi || {};
        if (!["cs", "sck", "mosi"].every((k) => typeof s[k] === "number")) err("init-bus-missing", "The ST7701's setup bus pins are incomplete: it shows nothing until set up.", "Add its cs, sck and mosi pins.");
      }
      const driver = driverFor(p.controller, p.interface);
      if (this.startUp && this.chip === "ESP32-S3") p.start_up = this.startUp;   // only the ESP32-S3's experimental image takes a table (HW-288)
      else if (driver.how === "refused") err("controller-unsupported", driver.buses ? `The panel firmware drives the ${p.controller} on another bus than ${p.interface}: this screen would stay dark.`
        : `The panel firmware has no ${p.controller} driver: this screen would stay dark.`, "Check the controller name against the board.", p.controller);
      else if (p.controller && driver.how === "ili9341")
        this.warn("controller-unsupported", `The panel firmware has no ${p.controller} driver: it would start an ILI9341 driver instead.`, "Check the controller name against the board.");
    }
    if (!(p.width > 0 && p.height > 0)) err("size-missing", "The file states no resolution: the screen cannot be laid out.", "Add the width and height in pixels.");
    for (const r of this.refusedList) err("pin-refused", `${r.path}: ${r.why}.`, "Correct the pin, or say which chip the board has.", r.gpio);

    const name = this.hint.name || this.hint.model;
    const id = slug(o.id || name || [p.controller, p.width && `${p.width}x${p.height}`].filter(Boolean).join("-") || "imported");
    const inputSha = sha256(input);
    const board = order({
      id, name: name ? redact(name) : `Imported ${p.controller || "panel"} ${p.width || "?"}x${p.height || "?"}`,
      ...(this.hint.vendor ? { vendor: redact(this.hint.vendor) } : {}),
      unverified: true,
      status: "imported",
      import: { format: this.format, ...(this.formatVersion ? { format_version: this.formatVersion } : {}), importer: IMPORTER, input_sha256: inputSha },
      panel: { ...p, unverified: true },
      ...(b.touch.controller || Object.keys(b.touch.pins).length ? { touch: { ...b.touch, unverified: true } } : {}),
      mcu: { ...b.mcu, unverified: true },
    });
    const unmappedPaths = [...new Set(this.unmappedList.map((u) => u.path))];
    return {
      ok: errors.length === 0,
      format: this.format,
      board,
      unmapped: this.unmappedList,
      uncertain: this.uncertainList,
      warnings: this.warningList,
      refused: this.refusedList,
      errors,
      hint: Object.fromEntries(Object.entries(this.hint).map(([k, v]) => [k, redact(v)])),
      provenance: {
        format: this.format,
        format_version: this.formatVersion,
        importer: IMPORTER,
        input_sha256: inputSha,
        mapped: [...this.mappedPaths].sort(),
        unmapped: unmappedPaths.sort(),
        ignored: [...new Set(this.ignoredList)].sort(),
      },
    };
  }

  /** Every pin through judgePin(); a refused pin becomes "unknown", which boardgen and the page never drive. */
  judgePins(chip) {
    const seen = new Map();
    const visit = (where, v, role) => {
      if (typeof v !== "number") return v;
      const j = judgePin(chip, v, { input: INPUT_ROLES.has(role), uartConsole: !!this.opts.uartConsole, pkgVer: this.opts.pkgVer });
      const path = this.from[where.replace(/\[\d+\]$/, "")] || where;
      if (!j.ok) { this.refusedList.push({ path, board_path: where, role, gpio: v, why: j.why || "reserved" }); return "unknown"; }
      if (j.warn) this.warn("strap-pin", `${path} uses GPIO ${v}, a strapping pin: the chip reads its level at reset.`, "Check the board holds it at its boot level.", path);
      if (!INPUT_ROLES.has(role) || where.startsWith("touch.")) {
        const prev = seen.get(v);
        if (prev && !sharedOk(prev, where)) this.warn("pin-conflict", `GPIO ${v} is both ${this.from[prev] || prev} and ${path}: one of them is wrong.`, "Correct the pin that is not on the board.");
        seen.set(v, where);
      }
      return v;
    };
    const walk = (obj, base) => {
      for (const [k, v] of Object.entries(obj || {})) {
        const where = `${base}.${k}`;
        if (Array.isArray(v)) obj[k] = v.map((x, i) => visit(`${where}[${i}]`, x, "data"));
        else if (v && typeof v === "object") walk(v, where);
        else obj[k] = visit(where, v, k);
      }
    };
    walk(this.b.panel.pins, "panel.pins");
    walk(this.b.touch.pins, "touch.pins");
  }

  finishShape() {
    const p = this.b.panel;
    if (p.shape) return;
    const round = ROUND.test(p.controller || "") && p.width === p.height;
    p.shape = round ? "round" : "rect";
    this.uncertain("panel.shape", round ? `${p.controller} is a round-glass controller` : "no source states the glass shape; rect assumed");
  }

  finishTouch() {
    const t = this.b.touch;
    if (!t.controller && !Object.keys(t.pins).length) return;
    t.type ??= /XPT2046|STMPE610|NS2009|TSC2007/i.test(t.controller || "") ? "resistive" : "capacitive";
    t.bus ??= t.pins.cs !== undefined ? "spi" : "i2c";
    if (t.controller && !touchFamily(t.controller)) this.warn("touch-unsupported", `The panel firmware has no ${t.controller} driver: touch will not respond.`, "Use the panel without touch.");
    else if (t.bus !== "i2c" && !SPI_TOUCH.includes(this.chip || "ESP32")) this.warn("touch-unsupported", `The panel firmware for the ${this.chip} reads I2C touch only: this touch will not respond.`, "Use the panel without touch.");
  }
}

/** Two roles that may legitimately share a pin. */
function sharedOk(a, b) {
  const ab = [a, b].map((x) => x.split(".").pop()).sort().join("+");
  return ab === "mosi+mosi" || ab === "sck+sck" || ab === "miso+miso" || /init_spi/.test(a + b) && /panel\.pins\.(cs|rst)/.test(a + b);
}

/** esp32s3, ESP32-S3, esp32-s3-devkitc-1, ESP32S3 → "ESP32-S3". */
export function chipName(s) {
  if (!s) return null;
  const t = String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (t.includes("esp32s2")) return "ESP32-S2";
  if (otherChip(s)) return null;
  for (const [k, v] of [["esp32s3", "ESP32-S3"], ["esp32c3", "ESP32-C3"], ["esp32p4", "ESP32-P4"]]) if (t.includes(k)) return v;
  if (t.startsWith("esp32") || t === "esp32dev") return "ESP32";
  return null;
}

/** The chip a name says when the panel firmware has no build for it, else null: esp32-c6-devkitc-1 → "ESP32-C6". */
export function otherChip(s) {
  const t = String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const c = /esp32(s2|s31|c2|c5|c61|c6|h2|h4)/.exec(t);
  if (c) return `ESP32-${c[1].toUpperCase()}`;
  return /esp8266|esp8285/.test(t) ? "ESP8266" : /rp2040/.test(t) ? "RP2040" : /rp2350/.test(t) ? "RP2350" : null;
}

/** The id a board file and the panel's 32-byte id field can hold. */
export function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 31).replace(/-+$/, "") || "imported";
}

/** Board keys in the order boards/*.yml uses, empty blocks dropped. */
function order(board) {
  const p = board.panel;
  const panelOrder = ["width", "height", "interface", "controller", "model", "type", "color_mode", "invert", "rgb_order", "rotation", "unverified", "readback", "shape", "width_mm", "height_mm", "diagonal_mm", "pins", "timing"];
  const timingOrder = ["freq_write_hz", "pclk_hz", "hsync_pulse", "hsync_back", "hsync_front", "vsync_pulse", "vsync_back", "vsync_front", "hsync_active_low", "vsync_active_low", "pclk_active_neg"];
  const pins = p.pins || {};
  const pinOrder = ["sck", "mosi", "miso", "cs", "dc", "wr", "rd", "de", "vsync", "hsync", "pclk", "rst", "busy", "backlight", "backlight_active", "data", "init_spi"];
  const sorted = (o, keys) => Object.fromEntries([...keys.filter((k) => k in o), ...Object.keys(o).filter((k) => !keys.includes(k))].map((k) => [k, o[k]]));
  board.panel = sorted({ ...p, pins: sorted(pins, pinOrder), timing: sorted(p.timing || {}, timingOrder) }, panelOrder);
  if (!Object.keys(board.panel.timing || {}).length) delete board.panel.timing;
  if (board.touch) board.touch = sorted({ ...board.touch, pins: sorted(board.touch.pins, ["sda", "scl", "int", "rst", "cs", "sck", "mosi", "miso"]) }, ["controller", "addr", "type", "bus", "unverified", "poll_only", "freq_hz", "pins"]);
  return board;
}
