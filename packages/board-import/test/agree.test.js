// @req HW-40. One board's wiring written in each format imports to one wiring. Timing values the fixtures state
// differently (asserted here) are carried as written, never reconciled by an importer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { imp } from "./helpers.js";

const S3 = { chip: "ESP32-S3", uartConsole: true };

test("ESP32-4848S040: ESPHome, openHASP, PlatformIO and Tasmota agree on every pin", () => {
  const all = {
    esphome: imp("esphome/guition-4848s040.yaml", S3), openhasp: imp("openhasp/esp32-s3-4848S040.ini", S3),
    platformio: imp("platformio/esp32-4848S040CIY1.json", S3), tasmota: imp("tasmota/ESP32S3-4848S040_display.ini", S3),
  };
  for (const [k, r] of Object.entries(all)) assert.deepEqual(r.errors, [], k);
  const pins = (r) => { const { de, vsync, hsync, pclk, backlight, data, init_spi } = r.board.panel.pins; return { de, vsync, hsync, pclk, backlight, data, init_spi }; };
  for (const k of ["openhasp", "platformio", "tasmota"]) assert.deepEqual(pins(all[k]), pins(all.esphome), k);
  // Porches: the openHASP, PlatformIO and Tasmota fixtures state 50/20 back porches, the ESPHome one 20/10.
  for (const k of ["openhasp", "platformio", "tasmota"]) assert.equal(all[k].board.panel.timing.hsync_back, 50, k);
  assert.equal(all.esphome.board.panel.timing.hsync_back, 20);
  // Pixel clock: 12, 12, 12.5 and 6 MHz.
  assert.deepEqual(Object.values(all).map((r) => r.board.panel.timing.pclk_hz), [12e6, 12e6, 12.5e6, 6e6]);
});

test("ESP32-2432S028R (CYD): five formats agree on the panel's pins", () => {
  const E = { chip: "ESP32" };
  const all = {
    esphome: imp("esphome/cyd-2432s028r.yaml", E), openhasp: imp("openhasp/esp32-2432s028.ini", E),
    tft_espi: imp("tft_espi/cyd-User_Setup.h", E), lovyangfx: imp("lovyangfx/cyd-LovyanGFX_CYD_Settings.h", E),
    platformio: imp("platformio/esp32-2432S028R.json", E),
  };
  const pins = (r) => { const { sck, mosi, miso, cs, dc, backlight } = r.board.panel.pins; return { sck, mosi, miso, cs, dc, backlight }; };
  for (const [k, r] of Object.entries(all)) {
    assert.deepEqual(r.errors, [], k);
    assert.deepEqual(pins(r), { sck: 14, mosi: 13, miso: 12, cs: 15, dc: 2, backlight: 21 }, k);
    if (k !== "tft_espi") assert.equal(r.board.touch.pins.cs, 33, k); // this User_Setup leaves TOUCH_CS commented out
  }
});

test("M5Stack Dial: ESPHome and Tasmota agree where Tasmota states a pin", () => {
  const e = imp("esphome/m5stack-dial.yaml", S3).board.panel.pins, t = imp("tasmota/M5Stack_Dial_display.ini", S3).board.panel.pins;
  for (const k of ["sck", "mosi", "cs", "dc", "rst", "backlight"]) assert.equal(t[k], e[k], k);
});
