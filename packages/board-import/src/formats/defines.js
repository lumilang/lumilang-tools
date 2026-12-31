// @req HW-40. The TFT_eSPI macro vocabulary (TFT_MOSI, TFT_DC, ILI9341_DRIVER...), which openHASP's build flags
// and TFT_eSPI's User_Setup.h share. Input: name -> value, each with the source path it came from.
import { hz, gpio, controllerName, touchByAddr } from "../board.js";
import { tftEspiDefaults, openhaspLovyanDefaults, OPENHASP_BOARDS, MV } from "../library-defaults.js";
import { resolve } from "./constants.js";

/** openHASP TOUCH_DRIVER codes (src/drv/touch/touch_driver.h). */
const TOUCH_DRIVER = { "0x610": "STMPE610", "0x911": "GT911", "0x6336": "FT6336", "0x6206": "FT6206", "0x5206": "FT5206", "0x2046": "XPT2046", "0x816": "CST816", "0x3240": "CST3240", "0x1680": "GSL1680", "0x2007": "TSC2007", "0x21100": "TT21100" };

const SPI_PINS = { TFT_SCLK: "sck", TFT_MOSI: "mosi", TFT_MISO: "miso", TFT_CS: "cs", TFT_DC: "dc", TFT_RST: "rst", TFT_BUSY: "busy" };
const I80_PINS = { TFT_WR: "wr", TFT_RD: "rd", TFT_DC: "dc", TFT_CS: "cs", TFT_RST: "rst" };
const RGB_PINS = { TFT_DE: "de", TFT_VSYNC: "vsync", TFT_HSYNC: "hsync", TFT_PCLK: "pclk", TFT_RST: "rst" };
const RGB_TIMING = {
  TFT_HSYNC_PULSE_WIDTH: "hsync_pulse", TFT_HSYNC_BACK_PORCH: "hsync_back", TFT_HSYNC_FRONT_PORCH: "hsync_front",
  TFT_VSYNC_PULSE_WIDTH: "vsync_pulse", TFT_VSYNC_BACK_PORCH: "vsync_back", TFT_VSYNC_FRONT_PORCH: "vsync_front",
};
/** Flags that change nothing about wiring; consumed without comment. */
const NOISE = /^(LOAD_|SMOOTH_FONT|USER_SETUP_|SUPPORT_TRANSACTIONS|USE_HSPI_PORT|USE_FSPI_PORT|SPI_READ_FREQUENCY|SPI_TOUCH_FREQUENCY|TFT_DMA_CHANNEL|TFT_AUTO_FLUSH|LGFX_USE_V1|HASP_USE_|CORE_DEBUG|ARDUINO_|BOARD_HAS_PSRAM|USB_TXD|USB_RXD|BACKLIGHT_FREQUENCY|I2C_TOUCH_PORT)/;

/**
 * @param {import("../board.js").Builder} B @param {Map<string, {value: string, path: string}>} d
 * @param {{openhasp?: boolean}} [how]  openHASP turns by TFT_ROTATION and sets inversion itself
 */
export function applyDefines(B, d, { openhasp = false } = {}) {
  // A macro set to another macro of the same source: TFT_MOSI=LCD_MOSI.
  const known = new Map([...d].map(([k, e]) => [k, e.value]));
  d = new Map([...d].map(([k, e]) => [k, { ...e, value: resolve(e.value, known) }]));
  const get = (k) => d.get(k);
  const used = new Set();
  const take = (k) => { used.add(k); return d.get(k); };
  const num = (k) => { const e = take(k); return e ? Number(e.value) : undefined; };

  // The controller: <NAME>_DRIVER, the way both projects select it.
  for (const [k, e] of d) {
    const m = /^(\w+?)_DRIVER$/.exec(k);
    if (m && k !== "TOUCH_DRIVER" && e.value !== "0") {
      used.add(k);
      // RPI_DRIVER says how the display is wired, not its controller; RPI_ILI9486_DRIVER says both.
      if (k !== "RPI_DRIVER") B.set("panel.controller", controllerName(m[1].replace(/^RPI_/, "")), e.path);
    }
  }
  const isRgb = get("TFT_DE") || get("TFT_PCLK") || get("TFT_HSYNC");
  const isI80 = !isRgb && (get("TFT_WR") || get("TFT_D0") || get("TFT_PARALLEL_8_BIT") || get("TFT_PARALLEL_16_BIT"));
  const bus = isRgb ? "rgb" : isI80 ? "i80" : (get("TFT_MOSI") || get("TFT_SCLK")) ? "spi" : null;
  if (bus) B.set("panel.interface", bus, (get("TFT_DE") || get("TFT_WR") || get("TFT_MOSI") || get("TFT_SCLK") || get("TFT_D0"))?.path);
  for (const k of ["TFT_PARALLEL_8_BIT", "TFT_PARALLEL_16_BIT"]) take(k);

  const w = num("TFT_WIDTH"), h = num("TFT_HEIGHT");
  if (w) B.set("panel.width", w, get("TFT_WIDTH").path);
  if (h) B.set("panel.height", h, get("TFT_HEIGHT").path);

  const pins = bus === "rgb" ? RGB_PINS : bus === "i80" ? I80_PINS : SPI_PINS;
  for (const [k, role] of Object.entries(pins)) { const e = take(k); if (e) B.pin(`panel.pins.${role}`, e.value, e.path); }
  const bl = take("TFT_BL") || take("TFT_BCKL");
  if (bl) B.pin("panel.pins.backlight", bl.value, bl.path);
  const blOn = take("TFT_BACKLIGHT_ON");
  if (blOn) B.set("panel.pins.backlight_active", /^(LOW|0)$/i.test(blOn.value) ? "low" : "high", blOn.path);

  if (bus === "i80") {
    const data = [];
    for (let i = 0; i < 16 && get(`TFT_D${i}`); i++) data.push(take(`TFT_D${i}`));
    if (data.length) B.set("panel.pins.data", data.map((e) => gpio(e.value) ?? "unknown"), data[0].path);
  }
  if (bus === "rgb") {
    const grp = (c, n) => Array.from({ length: n }, (_, i) => take(`TFT_${c}${i}`)?.value);
    const r = grp("R", 5), g = grp("G", 6), b = grp("B", 5);
    if ([...r, ...g, ...b].every((x) => x !== undefined)) B.rgbData(r, g, b, { d0: "b" }, get("TFT_R0")?.path); // Arduino_GFX packs B0 at D0
    // The ST7701's 3-wire init bus is TFT_CS/SCLK/MOSI on an RGB board.
    for (const [k, role] of [["TFT_CS", "cs"], ["TFT_SCLK", "sck"], ["TFT_MOSI", "mosi"]]) { const e = take(k); if (e && gpio(e.value) !== "none") B.pin(`panel.pins.init_spi.${role}`, e.value, e.path); }
    for (const k of ["TFT_DC", "TFT_MISO", "TFT_BUSY"]) { const e = take(k); if (e && !/^-1$/.test(e.value)) B.unmapped(e.path, e.value, "an RGB panel has no such line"); }
    for (const [k, f] of Object.entries(RGB_TIMING)) { const v = num(k); if (v !== undefined) B.set(`panel.timing.${f}`, v, get(k).path); }
    // Arduino_GFX: hsync_idle_low = (polarity == 0), so polarity 1 idles high, an active-low pulse.
    for (const [k, f] of [["TFT_HSYNC_POLARITY", "hsync_active_low"], ["TFT_VSYNC_POLARITY", "vsync_active_low"]]) { const v = num(k); if (v !== undefined) B.set(`panel.timing.${f}`, v !== 0, get(k).path); }
    const neg = num("TFT_PCLK_ACTIVE_NEG");
    if (neg !== undefined) B.set("panel.timing.pclk_active_neg", neg !== 0, get("TFT_PCLK_ACTIVE_NEG").path);
    const pclk = take("TFT_PREFER_SPEED") || take("TFT_PCLK_FREQUENCY");
    if (pclk) B.set("panel.timing.pclk_hz", hz(pclk.value), pclk.path);
  } else {
    const f = take("SPI_FREQUENCY") || take("TFT_PREFER_SPEED");
    if (f) B.set("panel.timing.freq_write_hz", hz(f.value), f.path);
  }

  // openHASP calls invertDisplay(INVERT_COLORS), 0 unless stated, over whatever the driver's init and TFT_INVERSION_* sent.
  const inv = openhasp ? take("INVERT_COLORS") : take("INVERT_COLORS") || take("TFT_INVERSION_ON") || take("TFT_INVERSION_OFF");
  if (openhasp) for (const k of ["TFT_INVERSION_ON", "TFT_INVERSION_OFF"]) if (take(k)) B.mapped(get(k).path);
  if (inv) B.set("panel.invert", inv === get("TFT_INVERSION_OFF") ? false : inv.value !== "0", inv.path);
  const order = take("TFT_RGB_ORDER");
  // TFT_eSPI: `#if TFT_RGB_ORDER == 1` is RGB (TFT_RGB), anything else BGR.
  const stated = order ? (/^(1|TFT_RGB)$/.test(order.value) ? "rgb" : "bgr") : undefined;
  const rot = take("TFT_ROTATION");
  const turn = openhasp && rot && /^[0-7]$/.test(rot.value) ? Number(rot.value) : 0;
  let turnApplied = false;
  if (bus === "spi" || bus === "i80" || !bus) {
    // LGFX_USE_V1: openHASP drives the glass through LovyanGFX, whose tables are not TFT_eSPI's.
    const lovyan = openhasp && get("LGFX_USE_V1") && get("LGFX_USE_V1").value !== "0";
    const offset = lovyan ? take("TFT_OFFSET_ROTATION") : undefined;
    const def = lovyan
      ? openhaspLovyanDefaults(B.b.panel.controller, { rotation: turn, offset: offset && /^[0-7]$/.test(offset.value) ? Number(offset.value) : 0, board: OPENHASP_BOARDS.find((k) => get(k) && get(k).value !== "0") })
      : tftEspiDefaults(B.b.panel.controller, w, h, { rotation: turn, m5stack: d.has("M5STACK") });
    if (def) {
      if (stated && def.order) B.set("panel.rgb_order", stated, order.path);
      else if (stated) B.unmapped(order.path, order.value, "this driver sends a fixed colour order");
      const turned = def.mad !== undefined && !!(lovyan ? def.mad & MV : turn & 1);
      if (turned && (w || h)) { B.set("panel.width", h || def.size[1], get("TFT_HEIGHT")?.path); B.set("panel.height", w || def.size[0], get("TFT_WIDTH")?.path); }
      // openHASP calls invertDisplay(INVERT_COLORS), 0 unless stated.
      // ILI9486_Init.h sends INVOFF on a parallel bus and for a Raspberry Pi type display, INVON on any other.
      const rpi = ["RPI_DISPLAY_TYPE", "RPI_DRIVER", "RPI_ILI9486_DRIVER"].some((k) => get(k));
      const invert = openhasp ? false : B.b.panel.controller === "ILI9486" && (bus === "i80" || rpi) ? false : def.invert;
      B.libraryDefaults({ mad: def.mad, bgr: def.bgr, invert, size: def.size }, openhasp ? "openHASP" : "TFT_eSPI", { turned });
      turnApplied = !!rot && openhasp && def.mad !== undefined && /^[0-7]$/.test(rot.value);
      if (turnApplied) B.mapped(rot.path);
    } else if (stated) B.set("panel.rgb_order", stated, order.path);
  } else if (stated) B.set("panel.rgb_order", stated, order.path);
  if (rot && !turnApplied) B.unmapped(rot.path, rot.value, openhasp ? "a turn this importer does not apply; the orientation is chosen on the page" : "a software rotation; the orientation is chosen on the page");
  const model = take("HASP_MODEL");
  if (model) { B.hint.model = model.value.replace(/^"|"$/g, ""); B.mapped(model.path); }

  // Touch.
  const td = take("TOUCH_DRIVER");
  let tctrl = td ? TOUCH_DRIVER[td.value.toLowerCase().replace(/^0x0+/, "0x")] : null;
  if (td && !tctrl) B.unmapped(td.path, td.value, "an openHASP touch driver code this importer does not know");
  const addr = take("I2C_TOUCH_ADDRESS");
  if (addr) { const a = Number(addr.value); B.set("touch.addr", "0x" + a.toString(16).toUpperCase(), addr.path); tctrl ??= touchByAddr(a); }
  if (get("TOUCH_CS") && !tctrl) tctrl = "XPT2046"; // TFT_eSPI's only touch
  if (tctrl) B.set("touch.controller", tctrl, td?.path || get("TOUCH_CS")?.path || addr?.path);
  const tpins = { TOUCH_SDA: "sda", TOUCH_SCL: "scl", TOUCH_RST: "rst", TOUCH_IRQ: "int", TOUCH_INT: "int", TOUCH_CS: "cs", TOUCH_SCLK: "sck", TOUCH_MOSI: "mosi", TOUCH_MISO: "miso" };
  const spiTouch = !!get("TOUCH_CS") && gpio(get("TOUCH_CS").value) !== "none";
  for (const [k, role] of Object.entries(tpins)) {
    const e = take(k);
    if (!e) continue;
    if (spiTouch ? ["sda", "scl"].includes(role) : ["cs", "sck", "mosi", "miso"].includes(role)) continue;
    B.pin(`touch.pins.${role}`, e.value, e.path);
  }
  // TFT_eSPI's touch shares the display's SPI bus unless it names pins of its own.
  if (spiTouch && !["TOUCH_MISO", "TOUCH_MOSI", "TOUCH_SCLK"].some((k) => get(k)) && get("TFT_MISO")) B.pin("touch.pins.miso", get("TFT_MISO").value, get("TFT_MISO").path);
  const tf = take("I2C_TOUCH_FREQUENCY");
  if (tf && !spiTouch) B.set("touch.freq_hz", hz(tf.value), tf.path);

  for (const [k, e] of d) {
    if (used.has(k) || B.mappedPaths.has(e.path)) continue;
    if (NOISE.test(k)) { B.ignore(k); continue; }
    if (/^(TFT_|TOUCH_|SPI_|I2C_|ST77|ILI|GC9|DISPLAY_)/.test(k)) B.unmapped(e.path, e.value, "a display flag this importer does not map");
    else B.ignore(k);
  }
}

