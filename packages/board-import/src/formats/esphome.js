// @req HW-40. An ESPHome device YAML: esp32/psram for the MCU, spi/i2c for buses, display for the panel,
// touchscreen for touch, and the light whose output drives the backlight.
import { parseDocument } from "yaml";
import { Builder, controllerName, gpio, hz, touchByAddr } from "../board.js";
import { PRESETS } from "../esphome-presets.js";
import { BGR, ILI9341_OLD, ILI9XXX_INVERTED, ILI9XXX_MADCTL, MIPI_RGB, MIPI_SPI, MIPI_SPI_PARTIAL, MX, MY, ST7789V } from "../library-defaults.js";

export function detect(text) {
  return /^(esphome|esp32|display|touchscreen|substitutions):/m.test(text);
}

/** ESPHome's tags, kept as {tag, value} so nothing behind them is resolved or followed. */
const TAGS = ["!secret", "!lambda", "!include", "!extend", "!remove", "!env_var", "!include_dir_list", "!include_dir_named", "!include_dir_merge_list", "!include_dir_merge_named", "!force"].map((tag) => ({
  tag, identify: () => false,
  resolve: (v) => ({ tag, value: typeof v === "string" ? v : "" }),
}));

/** Defaults ESPHome applies when the YAML is silent, per platform (its display.py schemas). */
const RGB_DEFAULTS = {
  st7701s: { pclk: "16MHz", inverted: true, hpw: 10, hbp: 10, hfp: 20, vpw: 10, vbp: 10, vfp: 10, order: "BGR" },
  rpi_dpi_rgb: { pclk: "16MHz", inverted: true, hpw: 10, hbp: 10, hfp: 20, vpw: 10, vbp: 10, vfp: 10, order: "BGR" },
  mipi_rgb: { pclk: "16MHz", inverted: true, hpw: 10, hbp: 10, hfp: 20, vpw: 10, vbp: 10, vfp: 10, order: "RGB" },
};
/** ili9xxx models' native size, for a config that states no dimensions (ili9xxx/display.py MODELS). */
const ILI_SIZE = { ILI9341: [240, 320], ILI9342: [320, 240], ILI9481: [320, 480], ILI9486: [320, 480], ILI9488: [320, 480], ILI9488_A: [320, 480], ST7796: [320, 480], ST7789V: [240, 320], GC9A01A: [240, 240], GC9D01N: [160, 160], M5STACK: [320, 240], M5CORE: [320, 240], S3BOX: [320, 240], S3BOX_LITE: [320, 240], ST7735: [128, 160], "TFT_2.4": [240, 320], "TFT_2.4R": [240, 320], WAVESHARE_RES_3_5: [320, 480] };
/** ili9xxx models that name a board: the controller M5Stack and Espressif document for it. */
const ILI_BOARD = { M5STACK: "ILI9342", M5CORE: "ILI9342", S3BOX: "ILI9342", S3BOX_LITE: "ST7789" };
/** qspi_dbi models that name a board: the controller whose setup commands ESPHome sends them. */
const QSPI_BOARD = { JC4832W535: "AXS15231" };
/** mipi_spi models whose start-up commands are, step for step, a table the board service holds (lumilang-boards, start-up/). ESPHome users set such a
 * model for other boards with the same screen too: it names the screen's start, never the board, so every pin stays the file's own.
 * @type {Record<string, { chip: string, table: string }>} */
const START_UP = { JC3636W518V2: { chip: "ST77916", table: "st77916_rev2" } };
/** Controllers ESPHome's mipi_spi drives over four data lines unless the config says otherwise. */
const QUAD_CHIPS = /^(AXS15231|CO5300|SPD2010|ST77916)/i;
/** Presets of boards whose screen a power chip supplies, which this import cannot set up. */
const POWER_CHIP = new Set(["M5CORE2"]);
/** A model that names a screen chip; any other names a board, or how the screen is wired. */
const CHIP_NAME = /^(ST|ILI|GC|RM|AXS|CO|SH|NV|JD)\d/i;
const SPI_PLATFORMS = new Set(["ili9xxx", "st7789v", "mipi_spi", "ili9341", "st7735", "gc9a01", "waveshare_epaper", "ssd1351_spi", "st7567_spi"]);
const RGB_PLATFORMS = new Set(Object.keys(RGB_DEFAULTS));
const QSPI_PLATFORMS = new Set(["qspi_dbi", "qspi_amoled"]);

/** Takes out `<<: !include file`: what it would merge is not in this text, and an unread tag is no map to merge. */
function dropIncludes(node) {
  if (!Array.isArray(node?.items)) return;
  node.items = node.items.filter((item) => !(item?.key?.source === "<<" && item.value?.tag?.startsWith("!")));
  for (const item of node.items) dropIncludes(item && "value" in item && item.key ? item.value : item);
}

/** @param {string} text @param {import("../index.js").ImportOptions} [opts] */
export function importEsphome(text, opts = {}) {
  const B = new Builder("esphome", opts);
  const doc = parseDocument(text, { customTags: TAGS, uniqueKeys: false, prettyErrors: false, version: "1.1" });
  if (doc.errors.length) B.warn("parse", `The YAML has an error near line ${doc.errors[0].linePos?.[0]?.line ?? "?"}: some of it was not read.`, "Paste the config as ESPHome accepts it.");
  dropIncludes(doc.contents);
  const raw = doc.toJS({ maxAliasCount: 50 }) || {};
  const subs = raw.substitutions && typeof raw.substitutions === "object" ? raw.substitutions : {};
  const y = substitute(raw, subs);
  if (raw.packages) B.warn("packages", "This config pulls in packages: only what is written in it was read.", "Paste the package that holds the display, too.");

  const e = y.esphome || {};
  for (const [k, v] of [["name", e.name], ["friendly_name", e.friendly_name]]) if (typeof v === "string") { B.hint[k === "name" ? "name" : "friendly_name"] = v; B.mapped(`esphome.${k}`); }
  if (e.project?.name) { B.hint.model = String(e.project.name); B.mapped("esphome.project.name"); }
  if (e.min_version) { B.formatVersion = String(e.min_version); B.mapped("esphome.min_version"); }

  const esp = y.esp32;
  if (esp) {
    if (esp.variant) B.setChip(esp.variant, "esp32.variant");
    else if (esp.board) B.setChip(esp.board, "esp32.board");
    const fs = /^(\d+)MB$/i.exec(esp.flash_size || "");
    if (fs) B.set("mcu.flash_mb", Number(fs[1]), "esp32.flash_size");
  } else if (y.esp8266 || y.rp2040 || y.libretiny || y.bk72xx || y.rtl87xx || y.ln882x || y.nrf52 || y.host) {
    B.otherChip = { esp8266: "ESP8266", rp2040: "RP2040", nrf52: "nRF52", host: "host platform" }[["esp8266", "rp2040", "nrf52", "host"].find((k) => y[k])] || "LibreTiny chips";
  }
  if (y.psram) {
    const m = (y.psram || {}).mode;
    B.set("mcu.psram_mode", m === "octal" ? "oct" : m === "quad" ? "quad" : undefined, "psram.mode");
    B.uncertain("mcu.psram_mb", "psram: is present; ESPHome does not state its size");
    B.mapped("psram");
  }

  const spis = list(y.spi), i2cs = list(y.i2c);
  const displays = list(y.display);
  const pick = opts.display ?? displays.findIndex((d) => SPI_PLATFORMS.has(d.platform) || RGB_PLATFORMS.has(d.platform) || QSPI_PLATFORMS.has(d.platform) || d.platform === "mipi_dsi");
  if (displays.length > 1) B.warn("display-choice", `The config has ${displays.length} displays: display ${pick + 1} was imported.`, "Choose another display if that one is wrong.");
  const d = displays[pick];
  const dp = `display[${pick}]`;
  if (!d) {
    B.warn("no-display", displays.length ? `No display platform here can be imported (${displays.map((x) => x.platform).join(", ")}).` : "The config has no display section: there is no panel to import.", "Import the config that drives the screen.");
  } else {
    mapDisplay(B, d, dp, spis);
    if (d.platform === "mipi_spi") turnMipi(B, y, d, dp);
  }

  mapBacklight(B, y, d, dp);
  mapPower(B, y);
  mapTouch(B, y, i2cs, spis);

  // Every other top-level component is not display hardware; its name is kept, never its body.
  const used = new Set(["esphome", "esp32", "psram", "spi", "i2c", "display", "touchscreen", "output", "light", "substitutions"]);
  for (const k of Object.keys(y)) if (!used.has(k)) B.ignore(k);
  return B.finish(text);
}

/** ESPHome's own words for true and false, as a YAML value or as text: a quoted or substituted "false" is false. */
const TRUTH = { true: true, yes: true, on: true, enable: true, false: false, no: false, off: false, disable: false };

/** `o` with each of `keys` as true or false. A value the file does not hold is left out and marked open: it is asked for, never assumed. */
function truths(B, o, keys, path) {
  if (!o || typeof o !== "object") return o;
  const out = { ...o };
  for (const [k, where] of Object.entries(keys)) if (out[k] !== undefined) {
    const v = typeof out[k] === "boolean" ? out[k] : TRUTH[String(out[k]).trim().toLowerCase()];
    if (v !== undefined) { out[k] = v; continue; }
    B.unmapped(`${path}.${k}`, typeof out[k] === "string" ? out[k] : out[k]?.tag, "neither true nor false in this file");
    B.uncertain(where, "the file takes it from a value that is not in it");
    delete out[k];
  }
  return out;
}
const DISPLAY_TRUTHS = { invert_colors: "panel.invert", use_bgr: "panel.rgb_order", hsync_idle_low: "panel.timing.hsync_active_low", vsync_idle_low: "panel.timing.vsync_active_low", pclk_inverted: "panel.timing.pclk_active_neg" };
const TURN_TRUTHS = { swap_xy: "panel.rotation", mirror_x: "panel.rotation", mirror_y: "panel.rotation" };
const LIGHT_TRUTHS = { inverted: "panel.pins.backlight_active" };

function mapDisplay(B, written, dp, spis) {
  const p = written.platform;
  const stated = truths(B, written, DISPLAY_TRUTHS, dp);
  if (stated.transform) stated.transform = truths(B, stated.transform, TURN_TRUTHS, `${dp}.transform`);
  if (stated.backlight_pin) stated.backlight_pin = truths(B, stated.backlight_pin, LIGHT_TRUTHS, `${dp}.backlight_pin`);
  const at = (k) => `${dp}.${stated[k] === undefined && d[k] !== undefined ? "model" : k}`;
  const wired = p === "mipi_rgb" ? MIPI_RGB[String(stated.model || "").toUpperCase()] : null;
  const d = wired ? { ...wired, ...stated } : stated;
  if (wired) for (const [k, where] of [["dimensions", "panel.width"], ["data_pins", "panel.pins.data"], ["pclk_frequency", "panel.timing.pclk_hz"], ["pclk_inverted", "panel.timing.pclk_active_neg"]])
    if (stated[k] === undefined) B.uncertain(where, `not stated; ESPHome's ${String(stated.model).toUpperCase()} board preset`);
  const model = d.model ? String(d.model) : null;
  const preset = p === "mipi_spi" && model ? PRESETS[model.toUpperCase()] : null;
  const started = p === "mipi_spi" && B.opts.startUp && !d.init_sequence ? START_UP[model?.toUpperCase()] : null;
  if (started) B.startUp = started.table;
  const ctrl = started ? started.chip : p === "ili9xxx" || (p === "ili9341" && ILI_BOARD[model?.toUpperCase()]) ? ILI_BOARD[model?.toUpperCase()] || model : preset?.chip ? preset.chip : p === "qspi_dbi" && QSPI_BOARD[model?.toUpperCase()] ? QSPI_BOARD[model.toUpperCase()] : p === "st7789v" ? "ST7789" : p === "st7701s" ? "ST7701S" : p === "mipi_rgb" ? wired?.chip || (CHIP_NAME.test(model || "") ? model : null) : p === "st7735" ? "ST7735" : p === "rpi_dpi_rgb" ? null : model || p.toUpperCase();
  if (ctrl) B.set("panel.controller", controllerName(ctrl), at(p === "ili9xxx" || p === "mipi_rgb" ? "model" : "platform"));
  if (model && POWER_CHIP.has(model.toUpperCase())) B.supply = model;
  if (p === "mipi_rgb" && /^custom$/i.test(model || "") && list(d.init_sequence).length) B.ownSteps = true;
  if (p === "mipi_rgb" && model && !wired && !CHIP_NAME.test(model) && !["RPI", "CUSTOM"].includes(model.toUpperCase())) B.preset = model;
  if (model && !preset?.chip && !wired && (p === "mipi_rgb" || p === "mipi_spi" || p === "qspi_dbi") && !CHIP_NAME.test(model)) {
    B.unmapped(at("model"), model, "a board preset: its pins live in ESPHome's model table, not in this file");
    B.hint.model ??= model;
  }
  if (model && (preset || ILI_BOARD[model.toUpperCase()] || POWER_CHIP.has(model.toUpperCase()))) B.hint.model ??= model;
  if (d.enable_pin !== undefined || preset?.enable) B.enable = true;

  const dim = d.dimensions;
  if (dim && typeof dim === "object") {
    B.set("panel.width", Number(dim.width), at("dimensions.width"));
    B.set("panel.height", Number(dim.height), at("dimensions.height"));
    if (dim.offset_width || dim.offset_height) B.unmapped(at("dimensions.offset"), `${dim.offset_width || 0},${dim.offset_height || 0}`, "a RAM offset board files do not carry");
  } else if (typeof dim === "string" && /^\d+x\d+$/.test(dim)) {
    const [w, h] = dim.split("x").map(Number);
    B.set("panel.width", w, at("dimensions")); B.set("panel.height", h, at("dimensions"));
  } else if (d.width && d.height) {
    B.set("panel.width", Number(d.width), at("width")); B.set("panel.height", Number(d.height), at("height"));
  } else if (p === "st7735" && /^INITR_MINI_?160X80$/i.test(model || "")) {   // st7735.cpp: 80x160 unless device_width/height say otherwise
    B.set("panel.width", Number(d.device_width) || 80, at("model")); B.set("panel.height", Number(d.device_height) || 160, at("model"));
  } else if (model && ILI_SIZE[model.toUpperCase()]) {
    const [w, h] = ILI_SIZE[model.toUpperCase()];
    B.set("panel.width", w, at("model")); B.set("panel.height", h, at("model"));
    B.uncertain("panel.width", `${model}'s native size; the config states none`);
  }

  // rpi_dpi_rgb takes invert_colors and does nothing with it: it has no controller to tell.
  if (d.invert_colors !== undefined && p === "rpi_dpi_rgb") B.unmapped(at("invert_colors"), d.invert_colors, "ESPHome's rpi_dpi_rgb does not use it");
  else if (d.invert_colors !== undefined) B.set("panel.invert", !!d.invert_colors, at("invert_colors"));
  const order = d.color_order ? String(d.color_order).toUpperCase() : null;
  const tr = d.transform;
  if (tr && typeof tr === "object") {
    const rot = Object.fromEntries(["swap_xy", "mirror_x", "mirror_y"].filter((k) => tr[k]).map((k) => [k, true]));
    if (Object.keys(rot).length) B.set("panel.rotation", rot, at("transform")); else { B.from["panel.rotation"] = at("transform"); B.mapped(at("transform")); }
  }
  if (d.rotation !== undefined && p !== "mipi_spi") B.unmapped(at("rotation"), d.rotation, "a software rotation; the orientation is chosen on the page");
  if (d.init_sequence) B.unmapped(at("init_sequence"), `${list(d.init_sequence).length} entries`, "an init sequence; board files carry none");
  for (const k of ["lambda", "pages", "update_interval", "auto_clear_enabled", "id", "show_test_card", "color_palette", "draw_rounding", "byte_order", "pixel_mode", "buffer_size"]) if (d[k] !== undefined) B.ignore(at(k));

  if (RGB_PLATFORMS.has(p)) {
    const def = RGB_DEFAULTS[p];
    B.set("panel.interface", "rgb", at("platform"));
    for (const [k, role] of [["de_pin", "de"], ["vsync_pin", "vsync"], ["hsync_pin", "hsync"], ["pclk_pin", "pclk"], ["reset_pin", "rst"]]) if (d[k] !== undefined) B.pin(`panel.pins.${role}`, d[k], at(k));
    const dpins = d.data_pins;
    if (dpins && !Array.isArray(dpins)) {
      // ESPHome orders blue, green, red from D0 and tells the controller the colour order in its MADCTL;
      // rpi_dpi_rgb has no controller to tell, so it puts red first for BGR instead. Same pins either way.
      const o = order || def.order;
      B.rgbData(list(dpins.red), list(dpins.green), list(dpins.blue), { d0: "b", bgr: o === "BGR" }, at("data_pins"));
      if (!order) B.uncertain("panel.pins.data", `color_order not stated; ESPHome's ${p} default ${def.order} applied`);
    } else if (Array.isArray(dpins)) {
      // A plain list goes to the driver as it stands, in ESPHome's big-endian order: D8-D15 first.
      const pins = dpins.map((x) => gpio(x) ?? "unknown");
      B.set("panel.pins.data", pins.length === 16 ? [...pins.slice(8), ...pins.slice(0, 8)] : pins, at("data_pins"));
    }
    const num = (k, dflt, f) => {
      const v = d[k] ?? dflt;
      B.set(`panel.timing.${f}`, Number(v), d[k] !== undefined ? at(k) : undefined);
      if (d[k] === undefined) B.uncertain(`panel.timing.${f}`, `ESPHome's ${p} default`);
    };
    B.set("panel.timing.pclk_hz", hz(d.pclk_frequency ?? def.pclk), d.pclk_frequency !== undefined ? at("pclk_frequency") : undefined);
    if (d.pclk_frequency === undefined) B.uncertain("panel.timing.pclk_hz", `ESPHome's ${p} default`);
    num("hsync_pulse_width", def.hpw, "hsync_pulse"); num("hsync_back_porch", def.hbp, "hsync_back"); num("hsync_front_porch", def.hfp, "hsync_front");
    num("vsync_pulse_width", def.vpw, "vsync_pulse"); num("vsync_back_porch", def.vbp, "vsync_back"); num("vsync_front_porch", def.vfp, "vsync_front");
    // ESPHome leaves esp_lcd's hsync/vsync_idle_low at 0: both idle high, an active-low pulse.
    B.set("panel.timing.hsync_active_low", d.hsync_idle_low === undefined ? true : !d.hsync_idle_low, d.hsync_idle_low !== undefined ? at("hsync_idle_low") : undefined);
    B.set("panel.timing.vsync_active_low", d.vsync_idle_low === undefined ? true : !d.vsync_idle_low, d.vsync_idle_low !== undefined ? at("vsync_idle_low") : undefined);
    B.set("panel.timing.pclk_active_neg", !!(d.pclk_inverted ?? def.inverted), d.pclk_inverted !== undefined ? at("pclk_inverted") : undefined);
    if (d.pclk_inverted === undefined) B.uncertain("panel.timing.pclk_active_neg", `ESPHome's ${p} default`);
    if (p !== "rpi_dpi_rgb" && d.cs_pin !== undefined) {
      B.pin("panel.pins.init_spi.cs", d.cs_pin, at("cs_pin"));
      const bus = findSpi(spis, d.spi_id);
      if (bus) {
        B.pin("panel.pins.init_spi.sck", bus.clk_pin, `spi[${bus.__i}].clk_pin`);
        B.pin("panel.pins.init_spi.mosi", bus.mosi_pin, `spi[${bus.__i}].mosi_pin`);
      }
      for (const k of ["spi_mode", "data_rate"]) if (d[k] !== undefined) B.ignore(at(k));
    }
    if (d.enable_pin !== undefined) B.unmapped(at("enable_pin"), d.enable_pin, "a panel enable line board files do not carry");
    return;
  }

  const mode = QSPI_PLATFORMS.has(p) ? "quad" : p === "mipi_spi" ? String(d.bus_mode || { qspi: "quad", i80: "octal" }[preset?.bus] || (QUAD_CHIPS.test(ctrl || "") ? "quad" : "single")) : "single";
  if (mode === "quad") {
    B.set("panel.interface", "qspi", at(d.bus_mode ? "bus_mode" : p === "mipi_spi" ? "model" : "platform"));
    for (const [k, role] of [["cs_pin", "cs"], ["reset_pin", "rst"], ["backlight_pin", "backlight"]]) spiPin(B, d, k, role, preset?.bus === "qspi" ? preset : null, model, at);
    const bus = findSpi(spis, d.spi_id);
    if (bus) {
      B.pin("panel.pins.sck", bus.clk_pin, `spi[${bus.__i}].clk_pin`);
      list(bus.data_pins).slice(0, 4).forEach((x, i) => B.pin(`panel.pins.d${i}`, x, `spi[${bus.__i}].data_pins[${i}]`));
    } else B.warn("no-spi", "The display's SPI bus is not in this file: its clock and data pins are unknown.", "Paste the spi section too.");
    if (d.data_rate !== undefined) B.set("panel.timing.freq_write_hz", hz(d.data_rate), at("data_rate"));
    if (order) B.set("panel.rgb_order", order === "BGR" ? "bgr" : "rgb", at("color_order"));
    modelDefaults(B, p, model, d);
    if (d.spi_mode !== undefined) B.ignore(at("spi_mode"));
    return;
  }
  if (mode !== "single") {
    B.set("panel.interface", mode === "octal" ? "i80" : mode, at(d.bus_mode ? "bus_mode" : "model"));
    B.unmapped(at("platform"), p, `a display on ${mode} SPI, which this importer does not map`);
    return;
  }
  if (p === "mipi_dsi") {
    B.set("panel.interface", "mipi_dsi", at("platform"));
    if (d.reset_pin !== undefined) B.pin("panel.pins.rst", d.reset_pin, at("reset_pin"));
    B.unmapped(at("platform"), p, "DSI lanes and timing are not mapped yet");
    return;
  }
  if (SPI_PLATFORMS.has(p)) {
    B.set("panel.interface", "spi", at("platform"));
    for (const [k, role] of [["cs_pin", "cs"], ["dc_pin", "dc"], ["reset_pin", "rst"], ["busy_pin", "busy"], ["backlight_pin", "backlight"]]) spiPin(B, d, k, role, preset?.bus === "spi" ? preset : p === "st7789v" ? ST7789V[modelKey(model)] : null, model, at);
    const bus = findSpi(spis, d.spi_id);
    if (bus) {
      B.pin("panel.pins.sck", bus.clk_pin, `spi[${bus.__i}].clk_pin`);
      B.pin("panel.pins.mosi", bus.mosi_pin, `spi[${bus.__i}].mosi_pin`);
      if (bus.miso_pin !== undefined) B.pin("panel.pins.miso", bus.miso_pin, `spi[${bus.__i}].miso_pin`);
      else B.set("panel.pins.miso", "none", `spi[${bus.__i}]`);
    } else B.warn("no-spi", "The display's SPI bus is not in this file: its clock and data pins are unknown.", "Paste the spi section too.");
    if (d.data_rate !== undefined) B.set("panel.timing.freq_write_hz", hz(d.data_rate), at("data_rate"));
    if (order) B.set("panel.rgb_order", order === "BGR" ? "bgr" : "rgb", at("color_order"));
    modelDefaults(B, p, model, d);
    if (p === "waveshare_epaper") {
      B.set("panel.model", model, at("model"));
      B.uncertain("panel.controller", `waveshare_epaper model ${model}: the controller IC is not named in the config`);
    }
    for (const k of ["spi_mode", "full_update_every", "reset_duration", "eightbitcolor"]) if (d[k] !== undefined) B.ignore(at(k));
    return;
  }
  B.unmapped(at("platform"), p, "a display platform this importer does not map");
}

const modelKey = (model) => String(model || "").toUpperCase().replace(/ /g, "_");

/** One control pin: the config's own, else the one of ESPHome's board preset, marked uncertain. */
function spiPin(B, d, key, role, preset, model, at) {
  if (d[key] === false) return;   // `backlight_pin: no`: the screen has none of its own, so another part of the file may name it
  if (d[key] !== undefined) B.pin(`panel.pins.${role}`, d[key], at(key));
  else if (preset?.pins[role] !== undefined) {
    B.pin(`panel.pins.${role}`, preset.pins[role], at("model"));
    B.uncertain(`panel.pins.${role}`, `not stated; ESPHome's ${model.toUpperCase()} board preset`);
  }
}

/** What the platform and model drive where the YAML says nothing; a stated transform replaces the model's. */
function modelDefaults(B, p, model, d) {
  const name = modelKey(model);
  const found = p === "st7789v" ? [BGR, 1] : p === "st7735" ? [MX | MY | (d.use_bgr ? BGR : 0), d.invert_colors ? 1 : 0] : p === "qspi_dbi" ? [0, name === "JC3636W518" ? 1 : 0] : p === "ili9xxx" ? (name in ILI9XXX_MADCTL ? [ILI9XXX_MADCTL[name], ILI9XXX_INVERTED[name]] : null)
    : p === "ili9341" ? ILI9341_OLD[name] || null
    : p === "mipi_spi" ? MIPI_SPI[name] || (name === "CUSTOM" ? [BGR, 0] : null) : null;
  if (!found) return;
  const size = p === "st7789v" ? ST7789V[name]?.size : null;
  const [mad, invert, w = size?.[0], h = size?.[1]] = found;
  const library = `ESPHome ${p === "st7789v" ? p : `${p} ${name}`}`;
  B.libraryDefaults({ mad: d.transform && typeof d.transform === "object" ? undefined : mad, bgr: !!(mad & BGR),
    invert: invert === undefined ? undefined : !!invert, size: w ? [w, h] : undefined }, library);
}

/**
 * mipi_spi turns in the controller where the model has all three transforms (mipi_spi.h, reset_params_): 90 flips MX and MV, 180 MX and MY, 270 MY and MV.
 * The dimensions are those before the turn.
 */
function turnMipi(B, y, d, dp) {
  const model = d.model;
  // LVGL hands its own rotation to such a screen; it refuses a display that states one too, so the display's word goes first.
  const lvgl = list(y.lvgl).filter((l) => l && typeof l === "object"), mine = lvgl.find((l) => list(l.displays).includes(d.id)) || (lvgl.length === 1 ? lvgl[0] : undefined);
  const own = d.rotation !== undefined, path = own ? `${dp}.rotation` : "lvgl.rotation", said = own ? d.rotation : mine?.rotation, p = B.b.panel;
  if (said === undefined) return;
  const angle = /^(0|90|180|270)\s*(?:\u00b0|deg)?$/.exec(String(said).trim())?.[1];
  if (angle === "0") { B.mapped(path); return; }
  const chip = d.transform !== "disabled" && !MIPI_SPI_PARTIAL.has(modelKey(model)) && (modelKey(model) in MIPI_SPI || modelKey(model) === "CUSTOM");
  B.uncertain("panel.rotation", "the file turns this screen by `rotation`");
  if (chip && angle !== "180") for (const k of ["width", "height"]) B.uncertain(`panel.${k}`, "the file turns this screen on its side, and ESPHome's versions differ on which side is then the width");
  if (!angle || !chip) {
    B.unmapped(path, said, "a turn this importer does not apply; the orientation is chosen on the page");
    return;
  }
  const r = p.rotation || {}, flip = { 90: ["swap_xy", "mirror_x"], 180: ["mirror_x", "mirror_y"], 270: ["swap_xy", "mirror_y"] }[angle];
  const now = Object.fromEntries(["swap_xy", "mirror_x", "mirror_y"].filter((k) => !!r[k] !== flip.includes(k)).map((k) => [k, true]));
  B.set("panel.rotation", now, path);
  if (!Object.keys(now).length) delete p.rotation;
  if (angle !== "180" && p.width && p.height) { const [w, h] = [p.width, p.height]; B.set("panel.width", h, B.from["panel.height"]); B.set("panel.height", w, B.from["panel.width"]); }
}

/** An output or switch named for the screen's own supply, beside its light: without it the screen stays dark. */
const SCREEN_POWER = /(lcd|display|screen|tft|panel|back.?light)[ _-]*(power|pwr|enable|en|vcc|vdd)(?![a-z])/i;
function mapPower(B, y) {
  const pins = [...list(y.output), ...list(y.switch)].filter((o) => o?.pin !== undefined && SCREEN_POWER.test(`${o.id || ""} ${o.name || ""}`)).map((o) => gpio(o.pin));
  if (pins.some((g) => g !== "none" && g !== B.b.panel.pins.backlight)) B.enable = true;   // on an expander, too
}

/** The backlight: a light whose output names a ledc/gpio output with a pin. */
function mapBacklight(B, y, d, dp) {
  if (B.b.panel.pins.backlight !== undefined) return;
  const outs = list(y.output).map((o, i) => ({ ...o, __i: i })).sort((a, b) => SCREEN_POWER.test(a.id || "") - SCREEN_POWER.test(b.id || ""));   // a supply only where nothing else is the light
  const lights = list(y.light).map((l, i) => ({ ...l, __i: i }));
  const cand = lights.map((l) => ({ l, o: outs.find((o) => o.id && o.id === l.output && o.pin !== undefined) })).filter((x) => x.o);
  const named = (x) => /back.?light|display|lcd|tft|screen|\bbl\b/i.test(`${x.l.id || ""} ${x.l.name || ""} ${x.o.id || ""}`);
  let hit = cand.find(named);
  if (!hit && cand.length === 1 && d) { hit = cand[0]; B.uncertain("panel.pins.backlight", "the only light with an output pin; nothing names it the backlight"); }
  if (!hit) {
    const o = outs.find((x) => x.pin !== undefined && /back.?light|\bbl\b|lcd|tft/i.test(x.id || ""));
    if (o) hit = { o, l: null };
  }
  if (!hit) return;
  B.pin("panel.pins.backlight", hit.o.pin, `output[${hit.o.__i}].pin`);
  const out = truths(B, hit.o, LIGHT_TRUTHS, `output[${hit.o.__i}]`), inv = out.inverted || truths(B, out.pin, LIGHT_TRUTHS, `output[${hit.o.__i}].pin`)?.inverted;
  B.set("panel.pins.backlight_active", inv ? "low" : "high", `output[${hit.o.__i}]${hit.o.inverted !== undefined ? ".inverted" : ".pin"}`);
  if (hit.l) B.mapped(`light[${hit.l.__i}].output`);
}

function mapTouch(B, y, i2cs, spis) {
  const ts = list(y.touchscreen);
  if (!ts.length) return;
  const t = ts[0];
  const at = (k) => `touchscreen[0].${k}`;
  if (ts.length > 1) B.warn("touch-choice", `The config has ${ts.length} touchscreens: the first was imported.`, "Remove the others if the first is wrong.");
  const names = { gt911: "GT911", ft5x06: "FT5x06", ft63x6: "FT6336", cst816: "CST816", cst226: "CST226", xpt2046: "XPT2046", tt21100: "TT21100", chsc6x: "CHSC6X", ektf2232: "EKTF2232", axs15231: "AXS15231" };
  const name = names[t.platform] || String(t.platform).toUpperCase();
  B.set("touch.controller", name, at("platform"));
  for (const [k, role] of [["interrupt_pin", "int"], ["reset_pin", "rst"]]) if (t[k] !== undefined) B.pin(`touch.pins.${role}`, t[k], at(k));
  if (t.platform === "xpt2046") {
    B.set("touch.bus", "spi", at("platform"));
    if (t.cs_pin !== undefined) B.pin("touch.pins.cs", t.cs_pin, at("cs_pin"));
    const bus = findSpi(spis, t.spi_id);
    if (bus) {
      B.pin("touch.pins.sck", bus.clk_pin, `spi[${bus.__i}].clk_pin`);
      B.pin("touch.pins.mosi", bus.mosi_pin, `spi[${bus.__i}].mosi_pin`);
      if (bus.miso_pin !== undefined) B.pin("touch.pins.miso", bus.miso_pin, `spi[${bus.__i}].miso_pin`);
    }
  } else {
    B.set("touch.bus", "i2c", at("platform"));
    const bus = (t.i2c_id ? i2cs.find((b) => b.id === t.i2c_id) : i2cs[0]);
    if (bus) {
      const i = i2cs.indexOf(bus);
      B.pin("touch.pins.sda", bus.sda, `i2c[${i}].sda`);
      B.pin("touch.pins.scl", bus.scl, `i2c[${i}].scl`);
      if (bus.frequency !== undefined) B.set("touch.freq_hz", hz(bus.frequency, 1), `i2c[${i}].frequency`);
    } else B.warn("no-i2c", "The touchscreen's I2C bus is not in this file: its pins are unknown.", "Paste the i2c section too.");
    const addr = t.address !== undefined ? Number(t.address) : null;
    const dflt = { gt911: 0x5d, ft5x06: 0x38, ft63x6: 0x38, cst816: 0x15 }[t.platform];
    const a = addr ?? dflt;
    if (a) B.set("touch.addr", "0x" + a.toString(16).toUpperCase(), addr !== null ? at("address") : at("platform"));
    if (addr === null && dflt) B.uncertain("touch.addr", `${name}'s default address; a GT911 may also answer at 0x14`);
    if (addr !== null && touchByAddr(addr) && touchByAddr(addr) !== name && !(name.startsWith("FT") && touchByAddr(addr) === "FT5x06")) B.uncertain("touch.controller", `address 0x${addr.toString(16)} is usually a ${touchByAddr(addr)}`);
  }
  if (t.transform) B.unmapped(at("transform"), JSON.stringify(t.transform), "a touch transform; board files derive touch orientation from the panel");
  if (t.calibration) B.unmapped(at("calibration"), "", "resistive calibration values");
  for (const k of ["id", "display", "update_interval", "threshold", "on_touch", "on_release", "i2c_id", "spi_id"]) if (t[k] !== undefined) B.ignore(at(k));
}

function list(v) {
  return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v];
}
function findSpi(spis, id) {
  const all = spis.map((s, i) => ({ ...s, __i: i }));
  return id ? all.find((s) => s.id === id) : all[0];
}

/** `${name}`, `$name` and `${name | default("x")}`, as ESPHome puts them in before it reads the config; a value may name others in turn. */
const NAMED = /\$\{\s*(\w+)\s*(?:\|\s*default\(\s*["']?([^"')]*)["']?\s*\)\s*)?\}|\$(\w+)/g;
/** What substitutions may add to one file, in characters and parts together: far more than a board needs, and too little to stall a browser. */
const PUT_IN_MAX = 200000;
/** @param {any} v @param {any} subs @param {number} [depth] @param {{left: number}} [room]  what may still be put in, over the whole file */
function substitute(v, subs, depth = 0, room = { left: PUT_IN_MAX }) {
  const spend = (n) => { if ((room.left -= n) < 0) throw new Error("The file's substitutions grow too large: they name each other too many times. Paste the part that describes the display."); };
  const held = (name) => (Object.hasOwn(subs, name) ? subs[name] : undefined);
  if (depth) spend(1);
  if (typeof v === "string") {
    const whole = /^\$\{\s*(\w+)\s*\}$|^\$(\w+)$/.exec(v.trim()), block = whole && held(whole[1] || whole[2]);
    if (block && typeof block === "object" && depth < 8) return substitute(block, subs, depth + 1, room);
    const put = v.replace(NAMED, (m, a, other, b) => {
      const one = held(a || b), text = one !== undefined && typeof one !== "object" ? String(one) : other ?? m;
      spend(text.length + 1);
      return text;
    });
    return put !== v && depth < 8 ? substitute(put, subs, depth + 1, room) : put;
  }
  if (Array.isArray(v)) return v.map((x) => substitute(x, subs, depth, room));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [String(substitute(k, subs, depth, room)), substitute(x, subs, depth, room)]));
  return v;
}
