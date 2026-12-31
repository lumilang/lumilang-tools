// @req HW-40. Each importer on configs in each format's real shape (test/fixtures/sources.json): what it reads, what it says it could not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { imp, fixture } from "./helpers.js";
import { detectFormat, importBoard, toBoardYaml } from "../src/index.js";

const ALL = {
  "esphome/guition-4848s040.yaml": "esphome", "esphome/m5stack-dial.yaml": "esphome", "esphome/cyd-2432s028r.yaml": "esphome",
  "openhasp/esp32-s3-4848S040.ini": "openhasp", "openhasp/esp32-terminal.ini": "openhasp", "openhasp/esp32-2432s028.ini": "openhasp",
  "tft_espi/cyd-User_Setup.h": "tft_espi", "lovyangfx/cyd-LovyanGFX_CYD_Settings.h": "lovyangfx",
  "platformio/esp32-4848S040CIY1.json": "platformio", "platformio/esp32-2424S012C.json": "platformio", "platformio/esp32-2432S028R.json": "platformio",
  "tasmota/ESP32S3-4848S040_display.ini": "tasmota", "tasmota/M5Stack_Dial_display.ini": "tasmota", "tasmota/Elecrow_Terminal_ILI9488_p16_display.ini": "tasmota",
};

test("every fixture is detected as its own format", () => {
  for (const [f, fmt] of Object.entries(ALL)) assert.equal(detectFormat(fixture(f)), fmt, f);
  assert.equal(detectFormat("hello: world\n"), null);
  assert.equal(importBoard("not a board").ok, false);
});

test("every import is unverified, provenanced and boards/*.yml shaped", () => {
  for (const f of Object.keys(ALL)) {
    const r = imp(f, { chip: f.includes("2432") ? "ESP32" : f.includes("2424") ? "ESP32-C3" : "ESP32-S3", uartConsole: true });
    const b = r.board;
    assert.equal(b.unverified, true, f);
    assert.equal(b.panel.unverified, true, f);
    assert.equal(b.mcu.unverified, true, f);
    if (b.touch) assert.equal(b.touch.unverified, true, f);
    assert.equal(b.status, "imported");
    assert.match(b.id, /^[a-z0-9][a-z0-9-]{0,30}$/, f);
    assert.ok(["rect", "round"].includes(b.panel.shape), f);
    assert.equal(r.provenance.format, ALL[f]);
    assert.match(r.provenance.input_sha256, /^[0-9a-f]{64}$/);
    assert.equal(b.import.input_sha256, r.provenance.input_sha256);
    assert.ok(r.provenance.mapped.length > 5, `${f}: ${r.provenance.mapped.length} mapped`);
    assert.doesNotThrow(() => toBoardYaml(b));
  }
});

test("ESPHome 4848S040: RGB pins in esp_lcd order, the 3-wire bus from spi:, timing as written", () => {
  const r = imp("esphome/guition-4848s040.yaml", { uartConsole: true });
  assert.deepEqual(r.errors, []);
  const p = r.board.panel;
  assert.equal(p.interface, "rgb");
  assert.equal(p.controller, "ST7701S");
  assert.deepEqual(p.pins.data, [4, 5, 6, 7, 15, 8, 20, 3, 46, 9, 10, 11, 12, 13, 14, 0]);
  assert.deepEqual(p.pins.init_spi, { cs: 39, sck: 48, mosi: 47 });
  assert.equal(p.pins.backlight, 38);
  assert.deepEqual(p.timing, { pclk_hz: 12000000, hsync_pulse: 8, hsync_back: 20, hsync_front: 10, vsync_pulse: 8, vsync_back: 10, vsync_front: 10, hsync_active_low: true, vsync_active_low: true, pclk_active_neg: false });
  assert.deepEqual(r.board.touch.pins, { sda: 19, scl: 45 });
  assert.equal(r.board.mcu.chip, "ESP32-S3");
  assert.equal(r.hint.friendly_name, "Hall panel");
  assert.ok(r.unmapped.some((u) => u.path === "display[0].init_sequence"));
  assert.ok(r.provenance.ignored.includes("wifi") && r.provenance.ignored.includes("switch"));
});

test("ESPHome: substitutions resolve, a light's ledc output is the backlight, xpt2046 is SPI touch", () => {
  const r = imp("esphome/cyd-2432s028r.yaml");
  assert.equal(r.board.id, "yellowtft1");
  assert.equal(r.board.panel.pins.backlight, 21);
  assert.deepEqual(r.board.touch.pins, { int: 36, cs: 33, sck: 25, mosi: 32, miso: 39 });
  assert.ok(!r.warnings.some((w) => w.code === "touch-unsupported"));
  assert.equal(r.board.mcu.chip, "ESP32");
  assert.ok(r.unmapped.some((u) => u.path === "display[0].rotation"));
  assert.deepEqual(r.errors, []);
});

test("openHASP: extends and ${section.key} resolve, the chosen env wins", () => {
  const rgb = imp("openhasp/esp32-terminal.ini", { env: "esp32-terminal-rgb_16MB" });
  assert.equal(rgb.board.panel.interface, "i80");
  assert.equal(rgb.board.panel.pins.data.length, 16);
  assert.equal(rgb.hint.model, "ESP32-Terminal RGB");
  const spi = imp("openhasp/esp32-terminal.ini");
  assert.equal(spi.board.panel.interface, "spi");
  assert.ok(spi.warnings.some((w) => w.code === "env-choice"));
  assert.ok(spi.warnings.some((w) => w.code === "ini-include"));
});

test("Tasmota RGB: :B's swap bit undoes uDisplay's byte-swapped read; :V, :IS and :UTI map", () => {
  const r = imp("tasmota/ESP32S3-4848S040_display.ini", { uartConsole: true });
  const p = r.board.panel;
  assert.deepEqual(p.pins.data, [4, 5, 6, 7, 15, 8, 20, 3, 46, 9, 10, 11, 12, 13, 14, 0]);
  assert.deepEqual(p.pins.init_spi, { cs: 39, sck: 48, mosi: 47 });
  assert.equal(p.timing.pclk_hz, 6000000);
  assert.equal(r.board.touch.controller, "GT911");
  assert.equal(r.board.touch.pins.sda, "unknown");
  assert.ok(r.unmapped.some((u) => /GPIO template/.test(u.why)));
  // A descriptor with the swap bit clear reads the second eight pins as D0..D7.
  const flipped = importBoard(fixture("tasmota/ESP32S3-4848S040_display.ini").replace(":B,120,02", ":B,120,00"), { uartConsole: true });
  assert.deepEqual(flipped.board.panel.pins.data, [46, 9, 10, 11, 12, 13, 14, 0, 4, 5, 6, 7, 15, 8, 20, 3]);
});

test("Tasmota SPI: a * pin is the template's, never a guess", () => {
  const gc = importBoard(":H,GC9A01,240,240,16,SPI,*,*,*,*,*,*,*,*,40\n:S,2,1,0,1,80,80\n#\n", { chip: "ESP32-S3" });
  assert.equal(gc.board.panel.pins.sck, "unknown");
  assert.equal(gc.ok, false);
  assert.ok(gc.unmapped.filter((u) => u.value === "*").length >= 5);
});

test("PlatformIO smartdisplay: BGR colour space with R listed first is the same glass as B first", () => {
  const r = imp("platformio/esp32-4848S040CIY1.json", { uartConsole: true });
  assert.deepEqual(r.board.panel.pins.data, [4, 5, 6, 7, 15, 8, 20, 3, 46, 9, 10, 11, 12, 13, 14, 0]);
  assert.ok(r.uncertain.some((u) => u.path === "panel.pins.data"));
  assert.equal(r.hint.vendor, "Sunton");
  assert.equal(r.board.mcu.flash_mb, 16);
  assert.ok(r.unmapped.some((u) => u.path.endsWith("RELAY_1")));
  assert.ok(!JSON.stringify(r).includes("shop.example"), "the url is never kept");
});

test("LovyanGFX: member types give the parts, config blocks the pins", () => {
  const r = imp("lovyangfx/cyd-LovyanGFX_CYD_Settings.h");
  assert.equal(r.board.panel.controller, "ILI9341");
  assert.equal(r.board.panel.rgb_order, "rgb");   // rgb_order true: Panel_LCD sends MAD_RGB
  assert.equal(r.board.mcu.chip, "ESP32");
  assert.deepEqual(r.board.touch.pins, { int: "none", cs: 33, sck: 25, mosi: 32, miso: 39 });
});

test("TFT_eSPI: commented-out alternatives are not read", () => {
  const r = imp("tft_espi/cyd-User_Setup.h", { chip: "ESP32" });
  const p = r.board.panel.pins;
  assert.deepEqual([p.sck, p.mosi, p.miso, p.cs, p.dc, p.rst, p.backlight], [14, 13, 12, 15, 2, "none", 21]);
  assert.equal(r.board.panel.controller, "ILI9341");
  assert.deepEqual(r.errors, []);
});

test("a file for another chip is refused: its GPIO numbers name other pads", () => {
  const refusal = (r) => r.errors.filter((e) => e.code === "not-esp32").map((e) => e.message.split(",")[0]);
  assert.deepEqual(refusal(imp("openhasp/esp8266_st7735.ini", { chip: "ESP32" })), ["This config is for the ESP8266"]);
  const flags = "build_flags = -D ILI9341_DRIVER -D TFT_MOSI=13 -D TFT_SCLK=14 -D TFT_DC=2\n";
  const pio = (head) => importBoard(`[env:a]\n${head}\n${flags}`, { format: "openhasp", chip: "ESP32" });
  assert.deepEqual(refusal(pio("platform = espressif8266@4.2.1\nboard = huzzah")), ["This config is for the ESP8266"]);
  assert.deepEqual(refusal(pio("platform = espressif32\nboard = esp32-c6-devkitc-1")), ["This config is for the ESP32-C6"]);
  assert.equal(pio("platform = espressif32\nboard = lolin32").ok, true);
  assert.deepEqual(refusal(importBoard("esp8266:\n  board: d1_mini\ndisplay:\n  - platform: ili9xxx\n    model: ILI9341\n")), ["This config is for the ESP8266"]);
  assert.deepEqual(refusal(importBoard("esp32:\n  variant: esp32c6\ndisplay:\n  - platform: ili9xxx\n    model: ILI9341\n")), ["This config is for the ESP32-C6"]);
});

test("a chip with no panel image is refused however the file names it", () => {
  const code = (text, format) => importBoard(text, { format, chip: "ESP32-S3" }).errors.filter((e) => e.code === "not-esp32").map((e) => /the ([\w-]+)[, ]/.exec(e.message)[1]);
  const flags = "build_flags = -D ILI9341_DRIVER -D TFT_MOSI=13 -D TFT_SCLK=14 -D TFT_DC=2\n";
  const pio = (head) => code(`[env:a]\nplatform = espressif32\n${head}\n${flags}`, "openhasp");
  assert.deepEqual(pio("board = esp32-s2-saola-1"), ["ESP32-S2"]);
  assert.deepEqual(pio("board = esp32-s31-devkit"), ["ESP32-S31"]);
  assert.deepEqual(pio("board = custom\nboard_build.mcu = esp32c6"), ["ESP32-C6"]);
  assert.deepEqual(pio("board = custom\nboard_build.mcu = esp32s3"), []);
  const display = "display:\n  - platform: ili9xxx\n    model: ILI9341\n";
  assert.deepEqual(code(`nrf52:\n  board: x\n${display}`, "esphome"), ["nRF52"]);
  assert.deepEqual(code(`rtl87xx:\n  board: x\n${display}`, "esphome"), ["LibreTiny"]);
  assert.deepEqual(code('{"build": {"mcu": "rp2040"}, "upload": {}}', "platformio"), ["RP2040"]);
  assert.deepEqual(code('{"build": {"mcu": "stm32f407vgt6"}, "upload": {}}', "platformio"), ["STM32F407VGT6"]);
});

test("PlatformIO: the environment for the connected chip is read, and one for another family last", () => {
  const env = (name, platform, dc, board = "x") => `[env:${name}]\nplatform = ${platform}\nboard = ${board}\nbuild_flags = -D ILI9341_DRIVER -D TFT_MOSI=13 -D TFT_SCLK=14 -D TFT_DC=${dc}\n`;
  const r = importBoard(env("a", "espressif8266", 0) + env("b", "espressif32", 2), { format: "openhasp", chip: "ESP32" });
  assert.equal(r.ok, true);
  assert.equal(r.board.panel.pins.dc, 2);
  const two = env("a", "espressif32", 2, "esp32dev") + env("b", "espressif32", 4, "esp32-s3-devkitc-1");
  for (const [chip, dc] of [["ESP32", 2], ["ESP32-S3", 4]]) assert.equal(importBoard(two, { format: "openhasp", chip }).board.panel.pins.dc, dc, chip);
});

test("openHASP: the shared display sections a setup names are read, and a later flag wins", () => {
  const own = (head, flags) => importBoard(`[env:a]\nextends = ${head}\nboard = esp32dev\nbuild_flags =\n  ${flags.join("\n  ")}\n`, { format: "openhasp", chip: "ESP32" });
  const flags = ["${esp32.vspi}", "${lcd.ili9341}", "${touch.xpt2046}", "-D TFT_DC=2", "-D TFT_CS=5", "-D TOUCH_CS=21"];
  const r = own("arduino_esp32_v2, flash_4mb", [...flags, "-D SPI_FREQUENCY=20000000"]);
  assert.deepEqual(r.errors, []);
  const p = r.board.panel;
  assert.deepEqual([p.controller, p.width, p.height, p.pins.sck, p.pins.mosi, p.pins.miso, p.timing.freq_write_hz], ["ILI9341", 240, 320, 18, 23, 19, 20e6]);
  assert.equal(r.board.touch.controller, "XPT2046");
  assert.equal(own("arduino_esp32_v2", [...flags.slice(0, 2), "${touch.gt911}", "-D TFT_DC=2", "-D TFT_CS=5", "-D TOUCH_SDA=21", "-D TOUCH_SCL=22"]).board.touch.controller, "GT911");
  assert.equal(own("mybase", flags).ok, false, "another project's sections of the same name are not openHASP's");
  assert.ok(own("arduino_esp32_v2", ["${lcd.newer}", ...flags]).warnings.some((w) => w.code === "ini-include" && /lcd\.newer/.test(w.message)));
});

test("PlatformIO: a section whose keys are all indented is read, as PlatformIO reads it", () => {
  const r = importBoard("[base]\n  build_flags =\n    -D ILI9341_DRIVER\n    -D TFT_MOSI=13\n    -D TFT_SCLK=14\n    -D TFT_DC=2\n  lib_deps =\n    x\n[env:a]\nboard = esp32dev\nbuild_flags = ${base.build_flags}\n", { format: "openhasp", chip: "ESP32" });
  assert.equal(r.ok, true);
  assert.equal(r.board.panel.pins.dc, 2);
});

test("boardChoices: one entry per different display, without other chips and environments that show none", async () => {
  const { boardChoices } = await import("../src/index.js");
  const env = (name, board, flags) => `[env:${name}]\nboard = ${board}\nbuild_flags =\n  ${flags.join("\n  ")}\n`;
  const small = ["-D ILI9341_DRIVER", "-D TFT_WIDTH=240", "-D TFT_HEIGHT=320", "-D TFT_MOSI=13", "-D TFT_SCLK=14", "-D TFT_CS=15", "-D TFT_DC=2"];
  const big = ["-D ST7796_DRIVER", "-D TFT_WIDTH=320", "-D TFT_HEIGHT=480", ...small.slice(3)];
  const ini = env("cyd", "esp32dev", small) + env("cyd-debug", "esp32dev", [...small, "-D DEBUG=1"]) + env("cyd35", "esp32dev", big) + env("s3", "esp32-s3-devkitc-1", big)
    + env("mini", "d1_mini", small).replace("board = d1_mini", "platform = espressif8266\nboard = d1_mini") + "[env:tests]\nplatform = native\n";
  const got = boardChoices(ini, { chip: "ESP32" });
  assert.deepEqual(got.map((c) => [c.names, c.ok, c.controller, c.width, c.height]), [[["cyd", "cyd-debug"], true, "ILI9341", 240, 320], [["cyd35"], true, "ST7796", 320, 480]]);
  assert.equal(importBoard(ini, { chip: "ESP32", env: got[1].env }).board.panel.controller, "ST7796");
  assert.deepEqual(boardChoices(env("cyd", "esp32dev", small) + env("cyd-debug", "esp32dev", small)), [], "one display: nothing to choose");
  // A plain [panel] section beside [env:panel] is another section: the environment is the one read.
  const twin = env("cyd", "esp32dev", small) + env("panel", "esp32dev", big) + env("panel", "esp32dev", [...small.slice(0, 5), "-D TFT_CS=5", "-D TFT_DC=27"]).replace("[env:panel]", "[panel]");
  const two = boardChoices(twin, { chip: "ESP32" });
  assert.deepEqual(two.map((c) => [c.env, c.controller]), [["cyd", "ILI9341"], ["panel", "ST7796"]]);
  const picked = importBoard(twin, { chip: "ESP32", env: two[1].env }).board.panel;
  assert.deepEqual([picked.controller, picked.pins.cs, picked.pins.dc], ["ST7796", 15, 2]);
  assert.deepEqual(boardChoices("#define ILI9341_DRIVER\n#define TFT_MOSI 13\n"), []);
});

test("an error names the pin, chip or bus it is about", () => {
  const whats = (text, opts) => importBoard(text, opts).errors.map((e) => [e.code, e.what]);
  assert.deepEqual(whats("#define ILI9341_DRIVER\n#define TFT_WIDTH 240\n#define TFT_HEIGHT 320\n#define TFT_MOSI 13\n#define TFT_SCLK 14\n#define TFT_CS 6\n", { chip: "ESP32" }), [["pin-missing", "dc"], ["pin-refused", "6"]]);
  assert.ok(whats("[env:a]\nplatform = espressif8266\nboard = d1_mini\nbuild_flags = -D TFT_MOSI=13\n", { format: "openhasp" }).some(([c, w]) => c === "not-esp32" && w === "ESP8266"));
});

test("ESPHome: a merge of another file is left out, an anchor's merge is read", () => {
  const r = importBoard("<<: !include common/colors.yaml\nesp32: {variant: esp32s3}\nspi: {clk_pin: 6, mosi_pin: 5}\n.base: &base {cs_pin: 7, dc_pin: 4}\ndisplay:\n  - platform: ili9xxx\n    model: GC9A01A\n    <<: *base\n");
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.deepEqual([r.board.panel.pins.cs, r.board.panel.pins.dc], [7, 4]);
});

test("ESPHome: the st7789v and st7735 models give their size", () => {
  const show = (platform, model) => importBoard(`esp32: {board: esp32dev}\nspi: {clk_pin: 18, mosi_pin: 19}\ndisplay: [{platform: ${platform}, model: ${model}, cs_pin: 5, dc_pin: 16}]`).board.panel;
  const t = show("st7789v", "TTGO TDisplay 135x240"), d = show("st7735", "INITR_MINI160X80");
  assert.deepEqual([t.width, t.height, t.controller, t.pins.rst], [135, 240, "ST7789", 23]);
  assert.deepEqual([d.width, d.height, d.controller, d.rotation], [80, 160, "ST7735", { mirror_x: true, mirror_y: true }]);
});

test("ESPHome: the GUITION-4848S040 preset gives an RGB screen its pins, and the ST7701's own start-up is marked", () => {
  const r = importBoard("esp32: {variant: esp32s3}\nspi: {clk_pin: 48, mosi_pin: 47}\ndisplay: [{platform: mipi_rgb, model: GUITION-4848S040, pclk_frequency: 6MHz}]");
  assert.ok(r.board.panel.timing.pclk_hz === 6e6 && r.board.panel.controller === "ST7701S");
  assert.deepEqual(r.board.panel.pins.init_spi, { cs: 39, sck: 48, mosi: 47 });
  assert.deepEqual(r.board.panel.pins.data.slice(0, 5), [4, 5, 6, 7, 15]);
  assert.ok(r.uncertain.some((u) => u.path === "panel.start_up") && r.uncertain.some((u) => u.path === "panel.pins.data"));
});

test("LovyanGFX: a panel class the file derives itself is the panel it extends", () => {
  const blocks = "lgfx::Bus_SPI _b; { auto cfg = _b.config(); cfg.pin_sclk = 14; cfg.pin_mosi = 13; cfg.pin_dc = 2; _b.config(cfg); } { auto cfg = _p.config(); cfg.pin_cs = 15; cfg.panel_width = 240; cfg.panel_height = 320; _p.config(cfg); }";
  for (const own of ["class Panel_Own : public lgfx::Panel_ST7789 { void f() { } }; class L : public lgfx::LGFX_Device { Panel_Own _p;", "class L : public lgfx::LGFX_Device { class Panel_Own : public lgfx::Panel_ST7789 { void f() { } } _p;"])
    assert.equal(importBoard(own + blocks + "};", { chip: "ESP32" }).board.panel.controller, "ST7789", own);
});

test("ESPHome: a plain data_pins list is byte-swapped, so it names the same wires as the colour groups", () => {
  const rgb = (pins) => importBoard(`esp32: {variant: esp32s3}\nspi: {clk_pin: 48, mosi_pin: 47}\ndisplay: [{platform: st7701s, dimensions: 480x480, cs_pin: 39, de_pin: 18, hsync_pin: 16, vsync_pin: 17, pclk_pin: 21, color_order: RGB, data_pins: ${pins}}]`).board.panel.pins.data;
  const wires = [4, 5, 6, 7, 15, 8, 1, 3, 46, 9, 10, 11, 12, 13, 14, 0];
  assert.deepEqual(rgb("{red: [11, 12, 13, 14, 0], green: [8, 1, 3, 46, 9, 10], blue: [4, 5, 6, 7, 15]}"), wires);
  assert.deepEqual(rgb("[46, 9, 10, 11, 12, 13, 14, 0, 4, 5, 6, 7, 15, 8, 1, 3]"), wires);
});
