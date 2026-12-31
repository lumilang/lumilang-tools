// @req HW-40. A screen whose supply or light hangs on something the import cannot switch is refused, also where the file does not say so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { importBoard } from "../src/index.js";

const codes = (r) => r.errors.map((e) => e.code);
const header = (pins, extra = []) => ["#define ILI9341_DRIVER", "#define TFT_WIDTH 240", "#define TFT_HEIGHT 320", ...Object.entries(pins).map(([k, v]) => `#define TFT_${k} ${v}`), ...extra].join("\n");
const CORE2 = { MISO: 38, MOSI: 23, SCLK: 18, CS: 5, DC: 15, RST: -1 };

test("the M5Stack Core2's wiring is known by its pins: a power chip feeds its screen", () => {
  assert.ok(codes(importBoard(header(CORE2), { chip: "ESP32" })).includes("power-chip"));
  assert.ok(codes(importBoard(header({ ...CORE2, BL: -1 }), { chip: "ESP32" })).includes("power-chip"), "a light stated as none");
  const { MISO, ...write } = CORE2;
  assert.ok(codes(importBoard(header(write, ['#define USER_SETUP_INFO "M5Stack Core2"']), { chip: "ESP32" })).includes("power-chip"));
});

test("the same pins on another board, or with a light of its own, are no Core2", () => {
  const { MISO, ...write } = CORE2;
  assert.deepEqual(codes(importBoard(header(write), { chip: "ESP32" })), []);
  assert.deepEqual(codes(importBoard(header({ ...CORE2, BL: 32 }), { chip: "ESP32" })), []);
  assert.deepEqual(codes(importBoard(header({ MISO: 19, MOSI: 23, SCLK: 18, CS: 14, DC: 27, RST: 33, BL: 32 }, ["// also runs on the Core2"]), { chip: "ESP32" })), []);
});

const RGB = (light = "") => `esp32:
  variant: esp32s3
display:
  - platform: rpi_dpi_rgb
    dimensions: 800x480
    de_pin: 5
    hsync_pin: 46
    vsync_pin: 3
    pclk_pin: 7
    data_pins:
      red: [1, 2, 42, 41, 40]
      green: [39, 0, 45, 48, 47, 21]
      blue: [14, 38, 18, 17, 10]
${light}`;
test("the Waveshare RGB wiring has its light on an expander, whether the file says so or not", () => {
  assert.ok(codes(importBoard(RGB())).includes("expander-pin"));
  assert.ok(!codes(importBoard(RGB("output:\n  - platform: ledc\n    id: backlight\n    pin: 6\n"))).includes("expander-pin"));
});

const OUTPUTS = (...outs) => `esp32:
  variant: esp32s3
spi:
  clk_pin: 10
  mosi_pin: 11
display:
  - platform: ili9xxx
    model: GC9A01A
    cs_pin: 9
    dc_pin: 3
    dimensions: 240x240
output:
${outs.map(([id, pin]) => `  - platform: gpio\n    id: ${id}\n    pin: ${pin}`).join("\n")}
`;
test("an output for the screen's supply beside its light is an enable pin, and never taken for the light", () => {
  const r = importBoard(OUTPUTS(["lcd_power", 1], ["backlight_power", 2], ["backlight_pwm", 46]));
  assert.equal(r.board.panel.pins.backlight, 46);
  assert.ok(codes(r).includes("enable-pin"));
  const alone = importBoard(OUTPUTS(["backlight_en", 46]));
  assert.equal(alone.board.panel.pins.backlight, 46);
  assert.ok(!codes(alone).includes("enable-pin"), "the only one is the light itself");
});
