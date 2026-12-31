// @req HW-40. A LovyanGFX LGFX_Device class: member types say the panel, bus, light and touch; each
// `auto cfg = <member>.config(); cfg.x = v; ...` block says their settings. Code, read as a subset.
import { Builder, chipName, controllerName, gpio, hz } from "../board.js";
import { lovyanDefaults, MV } from "../library-defaults.js";
import { importBranches, stripComments } from "./branches.js";
import { constants, resolve } from "./constants.js";

export function detect(text) {
  return /lgfx::(Panel_|Bus_|LGFX_Device)/.test(text);
}

const BUS = { Bus_SPI: "spi", Bus_Parallel8: "i80", Bus_Parallel16: "i80", Bus_RGB: "rgb", Bus_QSPI: "qspi", Bus_I2C: "i2c" };

/** The index after the class body that opens behind `at`. */
function bodyEnd(src, at) {
  let depth = 0;
  for (let i = src.indexOf("{", at); i >= 0 && i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return i + 1;
  }
  return src.length;
}

/** The member declarations and each config block's assignments. */
export function parseLgfx(text) {
  const src = stripComments(text), known = constants(src);
  /** @type {Record<string, string>} member → lgfx type */
  const members = {};
  for (const m of src.matchAll(/lgfx::(\w+)\s+(\w+)\s*;/g)) members[m[2]] = m[1];
  // A class of the file's own that extends one panel class is that panel; its member is declared by its name or behind the class body.
  for (const m of src.matchAll(/\b(?:class|struct)\s+(\w+)\s*:\s*public\s+(?:lgfx::)?(Panel_\w+)/g)) {
    const own = src.match(new RegExp(`(?<!class|struct)\\s${m[1]}\\s+(\\w+)\\s*;`)) || /^\s*(\w+)\s*;/.exec(src.slice(bodyEnd(src, m.index)));
    if (own && !/^Panel_(Device|LCD)$/.test(m[2])) members[own[1]] ??= m[2];
  }
  /** @type {{member: string, type: string, sets: Record<string, string>}[]} */
  const blocks = [];
  for (const m of src.matchAll(/auto\s+(\w+)\s*=\s*(\w+)\.config(?:_detail)?\(\)\s*;([\s\S]*?)\2\.config(?:_detail)?\(\s*\1\s*\)/g)) {
    /** @type {Record<string, string>} */
    const sets = {};
    for (const a of m[3].matchAll(new RegExp(`\\b${m[1]}\\.(\\w+)\\s*=\\s*([^;]+);`, "g"))) sets[a[1]] = resolve(a[2], known);
    blocks.push({ member: m[2], type: members[m[2]] || "", sets });
  }
  return { members, blocks };
}

/** @param {string} text @param {import("../index.js").ImportOptions} [opts] */
export function importLovyanGfx(text, opts = {}) {
  return importBranches(text, chipName(opts.chip), (branch) => importOne(text, branch, opts));
}

function importOne(text, branch, opts) {
  const B = new Builder("lovyangfx", opts);
  const { members, blocks } = parseLgfx(branch);
  const types = Object.values(members);
  const panelType = types.find((t) => t.startsWith("Panel_"));
  const busType = types.find((t) => t.startsWith("Bus_"));
  if (panelType) B.set("panel.controller", controllerName(panelType.replace(/^Panel_/, "")), `lgfx::${panelType}`);
  if (busType) {
    if (!BUS[busType]) B.unmapped(`lgfx::${busType}`, busType, "a bus this importer does not know");
    else B.set("panel.interface", BUS[busType], `lgfx::${busType}`);
  }
  const touchType = types.find((t) => t.startsWith("Touch_"));
  if (touchType) B.set("touch.controller", controllerName(touchType.replace(/^Touch_/, "")).replace(/^FT5X06$/, "FT5x06"), `lgfx::${touchType}`);
  const isRgb = busType === "Bus_RGB";

  for (const { member, type, sets } of blocks) {
    const kind = type.startsWith("Bus_") ? "bus" : type.startsWith("Panel_") ? "panel" : type.startsWith("Light_") ? "light" : type.startsWith("Touch_") ? "touch" : "?";
    for (const [k, v] of Object.entries(sets)) {
      const path = `${member}.${k}`;
      if (!mapOne(B, kind, k, v, path, isRgb)) B.unmapped(path, v, kind === "?" ? "a config block of a member whose type is not declared" : "a setting this importer does not map");
    }
  }
  if (B.b.panel.pins.d0 !== undefined && B.b.panel.interface === "spi") B.b.panel.interface = "qspi";   // Bus_SPI with four data lines
  if (B.b.panel.interface === "qspi" && B.b.panel.rgb_order) B.uncertain("panel.rgb_order", "the panel class of a four-line display decides what rgb_order sends");
  // VSPI exists on the classic ESP32 only; S2/S3 name their hosts SPI2/SPI3 (FSPI).
  if (/\bVSPI_HOST\b/.test(text) && !opts.chip) { B.setChip("ESP32", "spi_host"); B.uncertain("mcu.chip", "VSPI_HOST exists only on the classic ESP32"); }
  // Panel_LCD on an SPI or parallel bus: the class's size and MADCTL, BGR unless cfg.rgb_order.
  const offsets = blocks.filter((b) => b.type.startsWith("Panel_") && b.sets.offset_rotation !== undefined);
  const offset = offsets.length ? offsets.at(-1).sets.offset_rotation : "0";
  const def = panelType && busType !== "Bus_RGB" && lovyanDefaults(panelType.replace(/^Panel_/, ""), /^[0-7]$/.test(offset) ? Number(offset) : 0);
  if (def) {
    const mad = /^[0-7]$/.test(offset) ? def.mad : undefined, p = B.b.panel;
    const turned = mad !== undefined && !!(mad & MV);
    // panel_width and panel_height are the glass's own; a board file names the size as it is drawn.
    if (turned && (p.width || p.height)) { const [w, h] = [p.width || def.size[0], p.height || def.size[1]]; B.set("panel.width", h, B.from["panel.height"]); B.set("panel.height", w, B.from["panel.width"]); }
    B.libraryDefaults({ mad, bgr: true, invert: def.invert, size: def.size }, "LovyanGFX", { turned });
    if (mad === undefined && offset !== "0") for (const b of offsets) B.unmapped(`${b.member}.offset_rotation`, offset, "a rotation offset this importer does not apply; the orientation is chosen on the page");
  }
  return B.finish(text);
}

function bool(v) { return /^(true|1)$/.test(v); }

/** One `cfg.k = v`. Returns false when nothing took it. */
function mapOne(B, kind, k, v, path, isRgb) {
  const pin = (role) => (B.pin(role, v, path), true);
  if (kind === "bus") {
    const spi = { pin_sclk: "sck", pin_mosi: "mosi", pin_miso: "miso", pin_dc: "dc" };
    const par = { pin_wr: "wr", pin_rd: "rd", pin_rs: "dc" };
    const rgb = { pin_henable: "de", pin_vsync: "vsync", pin_hsync: "hsync", pin_pclk: "pclk" };
    const t = { hsync_pulse_width: "hsync_pulse", hsync_back_porch: "hsync_back", hsync_front_porch: "hsync_front", vsync_pulse_width: "vsync_pulse", vsync_back_porch: "vsync_back", vsync_front_porch: "vsync_front" };
    const role = spi[k] || par[k] || rgb[k];
    if (role) return pin(`panel.pins.${role}`);
    const d = /^pin_d(\d+)$/.exec(k);
    if (d) { const data = B.b.panel.pins.data ??= []; data[Number(d[1])] = gpio(v) ?? "unknown"; B.from["panel.pins.data"] = path; B.mapped(path); return true; }
    if (t[k]) return (B.set(`panel.timing.${t[k]}`, Number(v), path), true);
    if (k === "freq_write") return (B.set(isRgb ? "panel.timing.pclk_hz" : "panel.timing.freq_write_hz", hz(v), path), true);
    // LovyanGFX: polarity 0 idles low (active high), as Arduino_GFX.
    if (k === "hsync_polarity") return (B.set("panel.timing.hsync_active_low", v !== "0", path), true);
    if (k === "vsync_polarity") return (B.set("panel.timing.vsync_active_low", v !== "0", path), true);
    if (k === "pclk_active_neg") return (B.set("panel.timing.pclk_active_neg", bool(v), path), true);
    if (/^pin_io[0-3]$/.test(k)) return pin(`panel.pins.d${k.slice(-1)}`);
    if (["spi_host", "spi_mode", "freq_read", "spi_3wire", "use_lock", "dma_channel", "panel"].includes(k)) return (B.ignore(path), true);
    return false;
  }
  if (kind === "panel") {
    if (k === "pin_cs") return pin(isRgb ? "panel.pins.init_spi.cs" : "panel.pins.cs");
    if (k === "pin_sclk" && isRgb) return pin("panel.pins.init_spi.sck");
    if (k === "pin_mosi" && isRgb) return pin("panel.pins.init_spi.mosi");
    if (k === "pin_rst") return pin("panel.pins.rst");
    if (k === "pin_busy") return /^-1$/.test(v) ? (B.mapped(path), true) : pin("panel.pins.busy");
    if (k === "panel_width") return (B.set("panel.width", Number(v), path), true);
    if (k === "panel_height") return (B.set("panel.height", Number(v), path), true);
    if (k === "invert") return (B.set("panel.invert", bool(v), path), true);
    if (k === "rgb_order") return (B.set("panel.rgb_order", bool(v) ? "rgb" : "bgr", path), true); // Panel_LCD: rgb_order ? MAD_RGB : MAD_BGR
    if (k === "readable") return (B.set("panel.readback", bool(v), path), true);
    if (k === "offset_rotation") return (B.mapped(path), true);   // applied with the class's own table, in importOne
    if (["dummy_read_pixel", "dummy_read_bits", "dlen_16bit", "bus_shared", "memory_width", "memory_height", "offset_x", "offset_y"].includes(k)) {
      if (/^memory_/.test(k)) B.uncertain("panel.width", "memory_width/height differ from the panel size in some configs; panel_width/height used");
      B.ignore(path);
      return true;
    }
    return false;
  }
  if (kind === "light") {
    if (k === "pin_bl") return pin("panel.pins.backlight");
    if (k === "invert") return (B.set("panel.pins.backlight_active", bool(v) ? "low" : "high", path), true);
    if (["freq", "pwm_channel"].includes(k)) return (B.ignore(path), true);
    return false;
  }
  if (kind === "touch") {
    const t = { pin_int: "int", pin_rst: "rst", pin_sda: "sda", pin_scl: "scl", pin_cs: "cs", pin_sclk: "sck", pin_mosi: "mosi", pin_miso: "miso" };
    if (t[k]) return /^-1$/.test(v) && !["int", "rst"].includes(t[k]) ? (B.mapped(path), true) : pin(`touch.pins.${t[k]}`);
    if (k === "i2c_addr") return (B.set("touch.addr", "0x" + Number(v).toString(16).toUpperCase(), path), true);
    if (k === "freq") return (B.set("touch.freq_hz", hz(v), path), true);
    if (/^(x_|y_)(min|max)$|^(bus_shared|offset_rotation|spi_host|i2c_port)$/.test(k)) return (B.ignore(path), true);
    return false;
  }
  return false;
}
