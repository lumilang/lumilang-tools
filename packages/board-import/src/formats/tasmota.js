// @req HW-40. A Tasmota uDisplay descriptor (tasmota/displaydesc/*.ini): one :H header line with the bus and pins,
// then sections. Field order is uDisplay.cpp's parser; a `*` pin comes from the device's GPIO template instead.
import { Builder, controllerName, touchByAddr } from "../board.js";

// uDisplay reads an empty field like `*`: the pin comes from the device's GPIO template. Never a 0, which is a pin of its own.
const open = (v) => v === "*" || (typeof v === "string" && v.trim() === "");
const wire = (v) => (open(v) ? "unknown" : Number(v));

export function detect(text) {
  return /^:H,\w[\w-]*,\d+,\d+,-?\d+,(SPI|PAR|RGB|I2C|DSI)/m.test(text);
}

/** @param {string} text @param {import("../index.js").ImportOptions} [opts] */
export function importTasmota(text, opts = {}) {
  const B = new Builder("tasmota", opts);
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith(";"));
  const end = lines.indexOf("#");
  const body = end >= 0 ? lines.slice(0, end) : lines;
  /** @type {{sec: string, args: string[], rows: string[][], at: number}[]} */
  const secs = [];
  for (const [i, l] of body.entries()) {
    if (l.startsWith(":")) { const [head, ...args] = l.slice(1).split(","); secs.push({ sec: head, args, rows: [], at: i + 1 }); }
    else if (secs.length) secs.at(-1).rows.push(l.split(","));
  }
  const sec = (s) => secs.find((x) => x.sec === s);
  const H = sec("H");
  if (!H) { B.warn("no-header", "The descriptor has no :H line: it names no display.", "Paste the whole descriptor file."); return B.finish(text); }
  const [name, w, h, bpp, iface, ...a] = H.args;
  const path = (k) => `:H.${k}`;
  B.set("panel.controller", controllerName(name), path("name"));
  B.set("panel.width", Number(w), path("width"));
  B.set("panel.height", Number(h), path("height"));
  B.mapped(path("bpp"));
  if (Number(bpp) === 1) B.set("panel.color_mode", "bw", path("bpp"));
  const pin = (where, v, k) => {
    if (open(v)) { B.set(where, "unknown", path(k)); B.unmapped(path(k), v, "taken from the Tasmota GPIO template, which this file does not carry"); }
    else B.pin(where, Number(v), path(k));
  };
  const lv = sec("B");
  const lvData = lv ? Number(lv.args[1]) : 0;
  if (lv) B.mapped(":B");

  if (iface === "SPI") {
    B.set("panel.interface", "spi", path("interface"));
    const [, cs, clk, mosi, dc, bl, rst, miso, mhz] = a;
    pin("panel.pins.cs", cs, "cs"); pin("panel.pins.sck", clk, "clk"); pin("panel.pins.mosi", mosi, "mosi");
    pin("panel.pins.dc", dc, "dc"); pin("panel.pins.backlight", bl, "bl"); pin("panel.pins.rst", rst, "rst"); pin("panel.pins.miso", miso, "miso");
    if (mhz) B.set("panel.timing.freq_write_hz", Number(mhz) * 1e6, path("speed"));
    B.mapped(path("bus_nr"));
    if (bpp === "1" && (lvData & 8)) B.unmapped(":B.busy_invert", 1, "an inverted BUSY line");
  } else if (iface === "PAR") {
    B.set("panel.interface", "i80", path("interface"));
    const [width, rst, cs, dc, wr, rd, bl, ...rest] = a;
    pin("panel.pins.rst", rst, "rst"); pin("panel.pins.cs", cs, "cs"); pin("panel.pins.dc", dc, "dc");
    pin("panel.pins.wr", wr, "wr"); pin("panel.pins.rd", rd, "rd"); pin("panel.pins.backlight", bl, "bl");
    const n = Number(width) === 8 ? 8 : 16;
    B.set("panel.pins.data", rest.slice(0, n).map(wire), path("data"));
    if (rest[n]) B.set("panel.timing.freq_write_hz", Number(rest[n]) * 1e6, path("speed"));
  } else if (iface === "RGB") {
    B.set("panel.interface", "rgb", path("interface"));
    const [de, vs, hs, pc, bl, ...rest] = a;
    pin("panel.pins.de", de, "de"); pin("panel.pins.vsync", vs, "vsync"); pin("panel.pins.hsync", hs, "hsync"); pin("panel.pins.pclk", pc, "pclk");
    pin("panel.pins.backlight", bl, "bl");
    // uDisplay reads the first eight into D8..D15 and the next into D0..D7, then swaps them back when :B's
    // swap_color bit (2) is set.
    const first = rest.slice(0, 8).map(wire), second = rest.slice(8, 16).map(wire);
    B.set("panel.pins.data", lvData & 2 ? [...first, ...second] : [...second, ...first], path("data"));
    if (rest[16]) B.set("panel.timing.pclk_hz", Number(rest[16]) * 1e6, path("speed"));
    const V = sec("V");
    if (V) {
      const [hpol, hfp, hpw, hbp, vpol, vfp, vpw, vbp, neg] = V.args.map(Number);
      const t = { hsync_pulse: hpw, hsync_back: hbp, hsync_front: hfp, vsync_pulse: vpw, vsync_back: vbp, vsync_front: vfp };
      for (const [k, v] of Object.entries(t)) B.set(`panel.timing.${k}`, v, ":V");
      B.set("panel.timing.hsync_active_low", hpol !== 0, ":V"); // polarity 0 sets hsync_idle_low
      B.set("panel.timing.vsync_active_low", vpol !== 0, ":V");
      B.set("panel.timing.pclk_active_neg", neg === 1, ":V");
    }
    const IS = secs.find((x) => x.sec === "IS");
    if (IS) {
      const [clk, mosi, cs, rst] = IS.args.map(wire);
      B.pin("panel.pins.init_spi.sck", clk, ":IS.clk"); B.pin("panel.pins.init_spi.mosi", mosi, ":IS.mosi"); B.pin("panel.pins.init_spi.cs", cs, ":IS.cs");
      if (Number(rst) >= 0) B.pin("panel.pins.rst", rst, ":IS.rst"); else B.mapped(":IS.rst");
    }
  } else {
    B.set("panel.interface", iface.toLowerCase(), path("interface"));
    B.unmapped(path("interface"), iface, `a ${iface} display; this importer maps SPI, PAR and RGB`);
  }

  // Init: count and INVON, never the bytes. The commands are MIPI DCS (0x21 INVON, 0x36 MADCTL).
  const I = secs.find((x) => x.sec === "I" || x.sec === "IS");
  if (I && I.rows.length) {
    B.unmapped(`:${I.sec}`, `${I.rows.length} commands`, "an init sequence; board files carry none");
    if (iface !== "RGB" && I.rows.some((r) => /^21$/i.test(r[0]))) { B.set("panel.invert", true, `:${I.sec}`); B.uncertain("panel.invert", "INVON (0x21) in the init sequence"); }
  }
  // On SPI the start then sends the first command of :i, "not inverted" to Tasmota, over the init's (DisplayInvert is 0 unless the person set it).
  const off = iface === "SPI" && Number(bpp) !== 1 && sec("i")?.args[0];
  if (off && /^2[01]$/.test(off)) { B.set("panel.invert", off === "21", ":i"); B.uncertain("panel.invert", "what Tasmota sends at the start while DisplayInvert is 0"); }
  else if ((iface === "SPI" || iface === "PAR") && Number(bpp) !== 1) B.libraryDefaults({ invert: false }, "Tasmota");
  // :r is the rotation at the start; its section holds the MADCTL byte. :H states the size at rotation 0, whatever its byte turns, so only an odd rotation swaps it.
  const r = sec("r"), turn = r && /^[0-3]$/.test(r.args[0]) ? r.args[0] : "0";
  const r0 = sec(turn);
  if (r0 && iface !== "RGB") {
    const mad = parseInt(r0.args[0], 16);
    const rot = { ...(mad & 0x20 ? { swap_xy: true } : {}), ...(mad & 0x40 ? { mirror_x: true } : {}), ...(mad & 0x80 ? { mirror_y: true } : {}) };
    if (Object.keys(rot).length) B.set("panel.rotation", rot, `:${turn}`);
    B.set("panel.rgb_order", mad & 0x08 ? "bgr" : "rgb", `:${turn}`);
    B.uncertain("panel.rotation", `from rotation ${turn}'s MADCTL bits; controllers differ in what MX/MY mean`);
    if (Number(turn) & 1) { B.set("panel.width", Number(h), path("height")); B.set("panel.height", Number(w), path("width")); }
  }
  if (r && r0 && iface !== "RGB" && r.args[0] === turn) B.mapped(":r");
  else if (r) B.unmapped(":r", r.args[0], "a start-up rotation; the orientation is chosen on the page");

  // Touch: :UTI (universal touch script) or :TI<bus>,addr,scl,sda[,irq[,rst]] or :TS,cs (XPT2046).
  const uti = sec("UTI");
  if (uti) {
    const [tname, mode, addr, rst, irq] = uti.args;
    B.set("touch.controller", controllerName(tname).replace(/^FT5X06$/, "FT5x06"), ":UTI.name");
    if (/^I/.test(mode)) {
      B.set("touch.bus", "i2c", ":UTI.mode");
      B.set("touch.addr", "0x" + addr.toUpperCase(), ":UTI.addr");
      B.pin("touch.pins.rst", wire(rst), ":UTI.rst"); B.pin("touch.pins.int", wire(irq), ":UTI.irq");
      B.set("touch.pins.sda", "unknown", ":UTI.mode"); B.set("touch.pins.scl", "unknown", ":UTI.mode");
      B.unmapped(":UTI.mode", mode, "the I2C bus pins come from the Tasmota GPIO template");
    } else B.unmapped(":UTI.mode", mode, "an SPI touch script");
    B.unmapped(":UT*", `${uti.rows.length} script lines`, "the touch script's register reads");
  }
  const ti = secs.find((x) => /^TI\d$/.test(x.sec));
  if (ti) {
    const [addr, scl, sda, irq, rst] = ti.args;
    const a = parseInt(addr, 16);
    B.set("touch.controller", touchByAddr(a) || "FT5206", `:${ti.sec}`);
    B.set("touch.addr", "0x" + a.toString(16).toUpperCase(), `:${ti.sec}.addr`);
    pin("touch.pins.scl", scl, "ti.scl"); pin("touch.pins.sda", sda, "ti.sda");
    if (irq !== undefined) pin("touch.pins.int", irq, "ti.irq");
    if (rst !== undefined) pin("touch.pins.rst", rst, "ti.rst");
  }
  const ts = sec("TS");
  if (ts) { B.set("touch.controller", "XPT2046", ":TS"); pin("touch.pins.cs", ts.args[0], "ts.cs"); }

  for (const s of secs) {
    const known = ["H", "B", "V", "IS", "I", "0", "r", "UTI", "S", "o", "O", "A", "R", "1", "2", "3", "D", "i", "TS", "TI1", "TI2"];
    if (["S", "o", "O", "A", "R", "1", "2", "3", "D", "i"].includes(s.sec)) B.ignore(`:${s.sec}`);
    else if (!known.includes(s.sec) && !/^UT/.test(s.sec)) B.unmapped(`:${s.sec}`, s.args.join(","), "a descriptor section this importer does not map");
  }
  return B.finish(text);
}
