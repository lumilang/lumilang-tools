// @req HW-40. A PlatformIO board JSON. Every one says the MCU, flash and PSRAM; the esp32-smartdisplay family
// (platformio-espressif32-sunton) also carries the display as -D macros named after esp_lcd's own config fields.
import { Builder, controllerName, gpio, hz } from "../board.js";

export function detect(text) {
  return /"build"\s*:/.test(text) && /"(mcu|upload|frameworks)"\s*:/.test(text);
}

/** "'-D NAME=VALUE'" strings, or one space-separated string, → Map(name → {value, path}). */
export function extraFlags(flags) {
  const list = Array.isArray(flags) ? flags : typeof flags === "string" ? [flags] : [];
  const out = new Map();
  for (const f of list) for (const m of String(f).replace(/'/g, "").matchAll(/-D\s*(\w+)(?:=(\S+))?/g))
    out.set(m[1], { value: m[2] ?? "1", path: `build.extra_flags.${m[1]}` });
  return out;
}

/** Whether the init list a board file hands the driver leaves the screen inverted: the last of INVOFF (0x20) and INVON (0x21) counts. */
const vendorInverts = (text) => /0x21/i.test([...text.matchAll(/\.cmd\s*=\s*(0x2[01])\b/gi)].at(-1)?.[1] || "");

/** @param {string} text @param {import("../index.js").ImportOptions} [opts] */
export function importPlatformIo(text, opts = {}) {
  const B = new Builder("platformio", opts);
  let j;
  try { j = JSON.parse(text); } catch (e) { B.warn("parse", "The file is not valid JSON: nothing could be read.", "Paste the whole board JSON file."); return B.finish(text); }
  if (j.name) B.hint.name = String(j.name);
  if (j.vendor) B.hint.vendor = String(j.vendor);
  if (j.build?.mcu) {
    B.setChip(j.build.mcu, "build.mcu");
    if (!/^esp32/i.test(j.build.mcu)) B.otherChip ??= String(j.build.mcu).toUpperCase();
  }
  const fs = /^(\d+)MB$/.exec(j.upload?.flash_size || "");
  if (fs) B.set("mcu.flash_mb", Number(fs[1]), "upload.flash_size");
  const mem = j.build?.arduino?.memory_type;
  if (mem) {
    if (/_opi$/.test(mem)) B.set("mcu.psram_mode", "oct", "build.arduino.memory_type");
    else if (/_qspi$/.test(mem)) B.set("mcu.psram_mode", "quad", "build.arduino.memory_type");
  }
  for (const k of ["url", "frameworks", "connectivity", "debug", "upload", "build.core", "build.f_cpu", "build.f_flash", "build.flash_mode", "build.hwids", "build.variant"]) B.ignore(k);

  const d = extraFlags(j.build?.extra_flags);
  const used = new Set();
  const get = (k) => { const e = d.get(k); if (e) used.add(k); return e; };
  if (get("BOARD_HAS_PSRAM")) B.uncertain("mcu.psram_mb", "BOARD_HAS_PSRAM: present, size not stated");

  // DISPLAY_<CTRL>_<SPI|PAR|I80|QSPI>: the driver and the bus; every other display macro is prefixed <CTRL>_.
  let ctrl = null, bus = null;
  for (const [k, e] of d) {
    const m = /^DISPLAY_([A-Z0-9]+)_(SPI|PAR|I80|QSPI)$/.exec(k);
    if (m) { used.add(k); ctrl = m[1]; bus = m[2]; B.set("panel.controller", controllerName(ctrl), e.path); }
  }
  const w = get("DISPLAY_WIDTH"), h = get("DISPLAY_HEIGHT");
  if (w) B.set("panel.width", Number(w.value), w.path);
  if (h) B.set("panel.height", Number(h.value), h.path);
  const bl = get("DISPLAY_BCKL");
  if (bl) B.pin("panel.pins.backlight", bl.value, bl.path);
  if (get("DISPLAY_BCKL_HIGH")) B.set("panel.pins.backlight_active", "high", "build.extra_flags.DISPLAY_BCKL_HIGH");
  if (get("DISPLAY_IPS")) B.set("panel.invert", true, "build.extra_flags.DISPLAY_IPS");
  else if (vendorInverts(text)) { B.set("panel.invert", true, "build.extra_flags.VENDOR_CONFIG"); B.uncertain("panel.invert", "INVON (0x21) in the file's own init list"); }
  else if (["SPI", "I80", "QSPI"].includes(bus)) B.libraryDefaults({ invert: false }, "esp32-smartdisplay");   // it inverts on DISPLAY_IPS alone
  const rot = {};
  for (const [k, f] of [["DISPLAY_SWAP_XY", "swap_xy"], ["DISPLAY_MIRROR_X", "mirror_x"], ["DISPLAY_MIRROR_Y", "mirror_y"]]) {
    const e = get(k);
    if (e && e.value === "true") { rot[f] = true; B.mapped(e.path); } else if (e) { B.from["panel.rotation"] = e.path; B.mapped(e.path); }
  }
  if (Object.keys(rot).length) B.set("panel.rotation", rot, "build.extra_flags.DISPLAY_SWAP_XY");

  if (ctrl) {
    const P = (s) => get(`${ctrl}_${s}`);
    const pin = (role, s) => { const e = P(s); if (e) B.pin(role, e.value, e.path); };
    const space = P("DEV_CONFIG_COLOR_SPACE") || P("DEV_CONFIG_RGB_ELE_ORDER");
    const bgr = !!space && /BGR/.test(space.value);
    if (bus === "PAR" && P("PANEL_CONFIG_PCLK")) {
      B.set("panel.interface", "rgb", `build.extra_flags.DISPLAY_${ctrl}_PAR`);
      for (const [role, s] of [["de", "DE"], ["vsync", "VSYNC"], ["hsync", "HSYNC"], ["pclk", "PCLK"]]) pin(`panel.pins.${role}`, `PANEL_CONFIG_${s}`);
      const grp = (c, n) => Array.from({ length: n }, (_, i) => P(`PANEL_CONFIG_DATA_${c}${i}`)?.value);
      // esp32-smartdisplay fills data_gpio_nums R0..R4, G0..G5, B0..B4: its "R" group sits at D0.
      B.rgbData(grp("R", 5), grp("G", 6), grp("B", 5), { d0: "r", bgr }, `build.extra_flags.${ctrl}_PANEL_CONFIG_DATA_R0`);
      const t = { HSYNC_PULSE_WIDTH: "hsync_pulse", HSYNC_BACK_PORCH: "hsync_back", HSYNC_FRONT_PORCH: "hsync_front", VSYNC_PULSE_WIDTH: "vsync_pulse", VSYNC_BACK_PORCH: "vsync_back", VSYNC_FRONT_PORCH: "vsync_front" };
      for (const [s, f] of Object.entries(t)) { const e = P(`PANEL_CONFIG_TIMINGS_${s}`); if (e) B.set(`panel.timing.${f}`, Number(e.value), e.path); }
      const pc = P("PANEL_CONFIG_TIMINGS_PCLK_HZ");
      if (pc) B.set("panel.timing.pclk_hz", hz(pc.value), pc.path);
      for (const [s, f] of [["HSYNC_IDLE_LOW", "hsync_active_low"], ["VSYNC_IDLE_LOW", "vsync_active_low"]]) {
        const e = P(`PANEL_CONFIG_TIMINGS_FLAGS_${s}`);
        if (e) B.set(`panel.timing.${f}`, !/^(true|1)$/.test(e.value), e.path); // idles high = an active-low pulse
      }
      const neg = P("PANEL_CONFIG_TIMINGS_FLAGS_PCLK_ACTIVE_NEG");
      if (neg) B.set("panel.timing.pclk_active_neg", /^(true|1)$/.test(neg.value), neg.path);
      pin("panel.pins.rst", "DEV_CONFIG_RESET");
      pin("panel.pins.init_spi.cs", "IO_3WIRE_SPI_LINE_CONFIG_CS");
      pin("panel.pins.init_spi.sck", "IO_3WIRE_SPI_LINE_CONFIG_SCL");
      pin("panel.pins.init_spi.mosi", "IO_3WIRE_SPI_LINE_CONFIG_SDA");
    } else if (bus === "SPI") {
      B.set("panel.interface", "spi", `build.extra_flags.DISPLAY_${ctrl}_SPI`);
      for (const [role, s] of [["sck", "SPI_BUS_SCLK"], ["mosi", "SPI_BUS_MOSI"], ["miso", "SPI_BUS_MISO"], ["cs", "SPI_CONFIG_CS"], ["dc", "SPI_CONFIG_DC"], ["rst", "DEV_CONFIG_RESET"]]) pin(`panel.pins.${role}`, s);
      const f = P("SPI_CONFIG_PCLK_HZ");
      if (f) B.set("panel.timing.freq_write_hz", hz(f.value), f.path);
      if (space) B.set("panel.rgb_order", bgr ? "bgr" : "rgb", space.path);
    } else if (bus === "QSPI") {
      B.set("panel.interface", "qspi", `build.extra_flags.DISPLAY_${ctrl}_QSPI`);
      for (const [role, s] of [["sck", "SPI_BUS_PCLK"], ["d0", "SPI_BUS_DATA0"], ["d1", "SPI_BUS_DATA1"], ["d2", "SPI_BUS_DATA2"], ["d3", "SPI_BUS_DATA3"], ["cs", "SPI_CONFIG_CS"], ["rst", "DEV_CONFIG_RESET"]]) pin(`panel.pins.${role}`, s);
      const f = P("SPI_CONFIG_PCLK_HZ");
      if (f) B.set("panel.timing.freq_write_hz", hz(f.value), f.path);
      if (space) B.set("panel.rgb_order", bgr ? "bgr" : "rgb", space.path);
    } else if (bus === "I80") {
      B.set("panel.interface", "i80", `build.extra_flags.DISPLAY_${ctrl}_I80`);
      for (const [role, s] of [["wr", "I80_BUS_CONFIG_WR"], ["dc", "I80_BUS_CONFIG_DC"], ["cs", "IO_I80_CONFIG_CS"], ["rd", "RD"], ["rst", "DEV_CONFIG_RESET"]]) pin(`panel.pins.${role}`, s);
      const data = [];
      let from;
      // An 8-bit bus wired to the controller's D8-D15 is numbered from there.
      for (let i = 0; i < 16; i++) { const e = P(`I80_BUS_CONFIG_DATA_GPIO_D${i}`); if (e) { from ??= i >= 8 ? 8 : 0; data[i - from] = gpio(e.value) ?? "unknown"; } }
      if (data.length) B.set("panel.pins.data", Array.from(data, (x) => x ?? "unknown"), `build.extra_flags.${ctrl}_I80_BUS_CONFIG_DATA_GPIO_D${from}`);
      if (space) B.set("panel.rgb_order", bgr ? "bgr" : "rgb", space.path);
    } else {
      B.unmapped(`build.extra_flags.DISPLAY_${ctrl}_${bus}`, bus, `a ${bus} panel; this importer maps SPI and RGB from esp32-smartdisplay`);
    }
    if (bus === "PAR" && space) B.mapped(space.path);
  } else if (![...d.keys()].some((k) => /^(TFT_|DISPLAY_)/.test(k))) {
    B.warn("no-display", "This board file describes the chip only: it states no display.", "Import the display's own config instead.");
  }

  // TOUCH_<CTRL>_<I2C|SPI>, then <CTRL>_I2C_CONFIG_* / <CTRL>_SPI_* / <CTRL>_TOUCH_CONFIG_*.
  for (const [k, e] of d) {
    const m = /^TOUCH_([A-Z0-9]+)_(I2C|SPI)$/.exec(k);
    if (!m) continue;
    used.add(k);
    const T = (s) => get(`${m[1]}_${s}`);
    const pin = (role, s) => { const x = T(s); if (x) B.pin(`touch.pins.${role}`, x.value, x.path); };
    B.set("touch.controller", m[1] === "CST816S" ? "CST816" : m[1], e.path);
    B.set("touch.bus", m[2].toLowerCase(), e.path);
    if (m[2] === "I2C") {
      pin("sda", "I2C_CONFIG_SDA"); pin("scl", "I2C_CONFIG_SCL");
      const f = T("I2C_CONFIG_MASTER_CLK_SPEED");
      if (f) B.set("touch.freq_hz", hz(f.value), f.path);
      const a = T("IO_I2C_CONFIG_DEV_ADDR");
      const ad = a && (/_([0-9A-F]{2})$/i.exec(a.value) || /^0x([0-9a-f]+)$/i.exec(a.value) || (/CST816S_ADDRESS$/.test(a.value) ? [null, "15"] : null));
      if (ad) B.set("touch.addr", "0x" + ad[1].toUpperCase(), a.path);
      else if (a) B.unmapped(a.path, a.value, "an address macro this importer cannot resolve");
      T("IO_I2C_CONFIG_DEV_ADDRESS");
    } else {
      pin("sck", "SPI_BUS_SCLK"); pin("mosi", "SPI_BUS_MOSI"); pin("miso", "SPI_BUS_MISO"); pin("cs", "SPI_CONFIG_CS");
    }
    pin("rst", "TOUCH_CONFIG_RST"); pin("int", "TOUCH_CONFIG_INT");
  }

  for (const [k, e] of d) {
    if (used.has(k) || B.mappedPaths.has(e.path)) continue;
    if (/^(BOARD_HAS_|ARDUINO_|LVGL_|CONFIG_ESP_LCD_TOUCH|ESP32_|TOUCH_(SWAP|MIRROR))/.test(k) || (ctrl && k.startsWith(`${ctrl}_`) && /(_QUAD|TRANS_QUEUE|CMD_BITS|PARAM_BITS|LSB_FIRST|OCTAL|INTR_FLAGS|MAX_TRANSFER|BUS_FLAGS|_HOST$|SPI_MODE$|BITS_PER_PIXEL|VENDOR_CONFIG|RESET_ACTIVE_HIGH|DC_LOW_ON_DATA|CLK_SRC|H_RES|V_RES|DATA_WIDTH|TRANS_ALIGN|_DISP$|DISP_ACTIVE_LOW|RELAX_ON_IDLE|FB_IN_PSRAM|DE_IDLE_HIGH|PCLK_IDLE_HIGH|EXPECT_CLK_SPEED|LCD_CMD_BYTES|LCD_PARAM_BYTES|USE_DC_BIT|DC_ZERO_ON_DATA|CS_HIGH_ACTIVE|KEEP_CS_INACTIVE|SPI_SPI_MODE)/.test(k))) { B.ignore(k); continue; }
    if (/^(GT911|CST816S|XPT2046|FT5X06|FT6X36)_/.test(k)) { B.ignore(k); continue; }
    B.unmapped(e.path, e.value, /^(RELAY|LED|RGB_LED|TF_|CDS|SPEAK|BUTTON)/.test(k) ? "a board peripheral, not the display" : "a macro this importer does not map");
  }
  return B.finish(text);
}
