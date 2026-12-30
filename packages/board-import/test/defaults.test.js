// @req HW-40. A file states only what differs from its library's defaults: the board carries what the library would drive.
import { test } from "node:test";
import assert from "node:assert/strict";
import { importBoard } from "../src/index.js";

const PINS = ["#define TFT_MOSI 13", "#define TFT_SCLK 14", "#define TFT_CS 15", "#define TFT_DC 2"];
const tft = (...lines) => importBoard([...lines, ...PINS].join("\n"), { chip: "ESP32", format: "tft_espi" }).board.panel;
const look = (p) => ({ w: p.width, h: p.height, bgr: p.rgb_order, invert: p.invert, rot: p.rotation });

test("TFT_eSPI: size, colour order, mirror and inversion of the driver when the file states none", () => {
  assert.deepEqual(look(tft("#define ILI9341_DRIVER")), { w: 240, h: 320, bgr: "bgr", invert: false, rot: { mirror_x: true } });
  assert.deepEqual(look(tft("#define ST7796_DRIVER")), { w: 320, h: 480, bgr: "bgr", invert: false, rot: { mirror_x: true } });
  assert.deepEqual(look(tft("#define ST7789_DRIVER")), { w: 240, h: 320, bgr: "rgb", invert: true, rot: undefined });
  assert.equal(tft("#define ST7789_DRIVER", "#define TFT_WIDTH 135", "#define TFT_HEIGHT 240").rgb_order, "bgr");
  assert.deepEqual(look(tft("#define GC9A01_DRIVER")), { w: 240, h: 240, bgr: "bgr", invert: true, rot: undefined });
  assert.equal(tft("#define ILI9341_DRIVER", "#define TFT_INVERSION_ON").invert, true);
  assert.deepEqual(tft("#define ST7735_DRIVER").rotation, { mirror_x: true, mirror_y: true });
});

test("TFT_eSPI: TFT_RGB_ORDER 1 is RGB, 0 is BGR, by number or by name", () => {
  for (const [v, want] of [["1", "rgb"], ["TFT_RGB", "rgb"], ["0", "bgr"], ["TFT_BGR", "bgr"]])
    assert.equal(tft("#define ILI9341_DRIVER", `#define TFT_RGB_ORDER ${v}`).rgb_order, want, v);
});

test("TFT_eSPI: a CRLF line with a trailing comment is read", () => {
  assert.equal(tft("#define ILI9341_DRIVER", "#define TFT_RST 4 // reset").pins.rst, 4);
  const p = importBoard(["#define ILI9341_DRIVER", "#define TFT_RST 4 // reset", ...PINS].join("\r\n"), { chip: "ESP32", format: "tft_espi" }).board.panel;
  assert.equal(p.pins.rst, 4);
});

test("TFT_eSPI: a touch on the display's own SPI bus reads the display's MISO", () => {
  const r = importBoard(["#define ILI9341_DRIVER", "#define TFT_MISO 12", "#define TOUCH_CS 33", ...PINS].join("\n"), { chip: "ESP32" });
  assert.deepEqual(r.board.touch.pins, { cs: 33, miso: 12 });
});

const lg = (panel, extra = "") => importBoard(`lgfx::${panel} _p; lgfx::Bus_SPI _b;
{ auto cfg = _b.config(); cfg.pin_sclk = 14; cfg.pin_mosi = 13; cfg.pin_dc = 2; _b.config(cfg); }
{ auto cfg = _p.config(); cfg.pin_cs = 15; ${extra} _p.config(cfg); }`, { chip: "ESP32" }).board.panel;

test("LovyanGFX: rgb_order true is RGB, and BGR is what an unset one sends", () => {
  assert.equal(lg("Panel_ILI9341", "cfg.rgb_order = true;").rgb_order, "rgb");
  assert.equal(lg("Panel_ILI9341", "cfg.rgb_order = false;").rgb_order, "bgr");
  assert.equal(lg("Panel_ILI9341").rgb_order, "bgr");
});

test("LovyanGFX: the panel class's size and inversion", () => {
  assert.deepEqual(look(lg("Panel_ST7796")), { w: 320, h: 480, bgr: "bgr", invert: false, rot: undefined });
  assert.equal(lg("Panel_ILI9488IPS").invert, true);
});

const ini = (body) => importBoard(body, { format: "openhasp" });
const flags = "build_flags =\n  -D ILI9341_DRIVER\n  -D TFT_MOSI=13\n  -D TFT_SCLK=14\n  -D TFT_DC=2\n  -D TFT_CS=15\n";

test("PlatformIO: the environment that states a display is read, with the shared [env] section", () => {
  const first = ini("[env:native]\nplatform = native\n[env:a]\nboard = esp32dev\n" + flags);
  assert.equal(first.board.panel.pins.dc, 2);
  const shared = ini("[env]\n" + flags + "[env:a]\nboard = esp32dev\n");
  assert.equal(shared.board.panel.pins.dc, 2);
});

test("openHASP: it inverts only on INVERT_COLORS, and turns by TFT_ROTATION", () => {
  const st = (more = "") => ini("[env:a]\nboard = esp32dev\nbuild_flags =\n  -D HASP_MODEL=x\n  -D ST7789_DRIVER\n  -D TFT_MOSI=13\n  -D TFT_SCLK=14\n  -D TFT_DC=2\n" + more).board.panel;
  assert.equal(st().invert, false);
  assert.equal(st("  -D INVERT_COLORS=1\n").invert, true);
  assert.equal(st("  -D TFT_INVERSION_ON=1\n").invert, false);
  assert.deepEqual(look(st("  -D TFT_ROTATION=1\n")), { w: 320, h: 240, bgr: "rgb", invert: false, rot: { swap_xy: true, mirror_x: true } });
});

const esp = (display) => importBoard(`esp32:\n  board: esp32dev\nspi:\n  clk_pin: 14\n  mosi_pin: 13\ndisplay:\n  - ${display}\n    cs_pin: 15\n    dc_pin: 2\n`).board.panel;

test("ESPHome: the model's colour order and mirroring unless the file states them", () => {
  assert.deepEqual(look(esp("platform: ili9xxx\n    model: ILI9341")), { w: 240, h: 320, bgr: "bgr", invert: undefined, rot: { mirror_x: true } });
  assert.equal(esp("platform: ili9xxx\n    model: ILI9341\n    transform: {mirror_x: false}").rotation, undefined);
  assert.equal(esp("platform: ili9xxx\n    model: ILI9341\n    color_order: rgb").rgb_order, "rgb");
  assert.deepEqual(look(esp("platform: mipi_spi\n    model: M5CORE2")), { w: 320, h: 240, bgr: "bgr", invert: true, rot: undefined });
  assert.deepEqual(look(esp("platform: st7789v\n    model: TTGO TDisplay 135x240\n    width: 135\n    height: 240")), { w: 135, h: 240, bgr: "bgr", invert: true, rot: undefined });
});
