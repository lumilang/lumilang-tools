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
  assert.deepEqual(look(esp("platform: ili9xxx\n    model: ILI9341")), { w: 240, h: 320, bgr: "bgr", invert: false, rot: { mirror_x: true } });
  assert.equal(esp("platform: ili9xxx\n    model: ILI9341\n    transform: {mirror_x: false}").rotation, undefined);
  assert.equal(esp("platform: ili9xxx\n    model: ILI9341\n    color_order: rgb").rgb_order, "rgb");
  assert.deepEqual(look(esp("platform: mipi_spi\n    model: M5CORE2")), { w: 320, h: 240, bgr: "bgr", invert: true, rot: undefined });
  assert.deepEqual(look(esp("platform: st7789v\n    model: TTGO TDisplay 135x240\n    width: 135\n    height: 240")), { w: 135, h: 240, bgr: "bgr", invert: true, rot: undefined });
});

const hasp = (...more) => ini("[env:a]\nboard = esp32dev\nbuild_flags =\n  -D HASP_MODEL=x\n  -D TFT_MOSI=13\n  -D TFT_SCLK=14\n  -D TFT_DC=2\n" + more.map((m) => `  -D ${m}\n`).join(""));
const unmapped = (r) => r.unmapped.some((u) => /TFT_ROTATION|TFT_RGB_ORDER/.test(u.path));

test("openHASP: TFT_ROTATION 4-7 is the driver's mirrored table, with M5STACK's own", () => {
  assert.equal(hasp("ILI9341_DRIVER", "TFT_ROTATION=6").board.panel.rotation, undefined);
  assert.deepEqual(hasp("ILI9341_DRIVER", "TFT_ROTATION=4").board.panel.rotation, { mirror_x: true, mirror_y: true });
  assert.deepEqual(hasp("ILI9341_DRIVER", "M5STACK", "TFT_ROTATION=1").board.panel.rotation, undefined);
  assert.deepEqual(hasp("ILI9341_DRIVER", "M5STACK", "TFT_ROTATION=3").board.panel.rotation, { mirror_x: true, mirror_y: true });
});

test("openHASP with LGFX_USE_V1 takes LovyanGFX's orientation and colour order, not TFT_eSPI's", () => {
  const v1 = (...more) => hasp("LGFX_USE_V1=1", ...more).board.panel;
  assert.equal(v1("ILI9488_DRIVER").rotation, undefined);
  assert.equal(v1("ILI9341_DRIVER").rotation, undefined);
  assert.deepEqual(v1("ILI9341_DRIVER", "TFT_ROTATION=2").rotation, { mirror_x: true, mirror_y: true });
  assert.deepEqual(v1("ILI9488_DRIVER", "TFT_ROTATION=6").rotation, { mirror_x: true });
  const wide = v1("ILI9341_DRIVER", "TFT_WIDTH=240", "TFT_HEIGHT=320", "TFT_ROTATION=1");
  assert.deepEqual([wide.width, wide.height, wide.rotation], [320, 240, { swap_xy: true, mirror_x: true }]);
  assert.deepEqual(v1("ILI9341_DRIVER", "TFT_ROTATION=1", "TFT_OFFSET_ROTATION=1").rotation, { mirror_x: true, mirror_y: true });
  assert.equal(v1("ST7789_DRIVER").rgb_order, "bgr");
  assert.equal(v1("ILI9341_DRIVER", "TFT_RGB_ORDER=1").rgb_order, "rgb");
  // ILI9481 flips by bits of its own: no default is claimed. LGFX_USE_V1=0 is TFT_eSPI again.
  assert.equal(unmapped(hasp("LGFX_USE_V1=1", "ILI9481_DRIVER", "TFT_ROTATION=1")), true);
  assert.deepEqual(hasp("LGFX_USE_V1=0", "ILI9488_DRIVER").board.panel.rotation, { mirror_x: true });
});

test("openHASP's own setup of the 2432S028R turns by TFT_ROTATION twice", () => {
  const cyd = (...more) => hasp("LGFX_USE_V1=1", "ESP32_2432S028R=1", ...more).board.panel.rotation;
  assert.equal(cyd("ILI9342_DRIVER", "TFT_ROTATION=4"), undefined);
  assert.deepEqual(cyd("ILI9341_DRIVER", "TFT_ROTATION=1"), { mirror_x: true, mirror_y: true });
});

test("openHASP: a turn that is not applied is reported", () => {
  assert.equal(unmapped(hasp("ILI9481_DRIVER", "TFT_ROTATION=1")), true);
  assert.equal(unmapped(hasp("ILI9341_DRIVER", "TFT_ROTATION=9")), true);
  assert.equal(unmapped(hasp("ILI9341_DRIVER", "TFT_ROTATION=1")), false);
});

test("openHASP: a turn swaps the size when only one side is stated", () => {
  const p = hasp("ILI9341_DRIVER", "TFT_WIDTH=240", "TFT_ROTATION=1").board.panel;
  assert.deepEqual([p.width, p.height], [320, 240]);
});

test("TFT_eSPI: no colour order is invented where the glass variant decides it, and an ignored one is reported", () => {
  assert.equal(tft("#define ST7735_DRIVER").rgb_order, undefined);
  const r = importBoard(["#define ILI9488_DRIVER", "#define TFT_RGB_ORDER 1", ...PINS].join("\n"), { chip: "ESP32" });
  assert.equal(r.board.panel.rgb_order, "bgr");
  assert.equal(unmapped(r), true);
});

test("an STMPE610 is a resistive touch", () => {
  assert.equal(hasp("ILI9341_DRIVER", "TOUCH_DRIVER=0x610", "TOUCH_CS=33").board.touch.type, "resistive");
});

test("LovyanGFX: a touch's offset_rotation does not turn the panel", () => {
  const r = importBoard(`lgfx::Panel_GC9D01 _p; lgfx::Bus_SPI _b; lgfx::Touch_XPT2046 _t;
{ auto cfg = _b.config(); cfg.pin_sclk = 14; cfg.pin_mosi = 13; cfg.pin_dc = 2; _b.config(cfg); }
{ auto cfg = _p.config(); cfg.pin_cs = 15; _p.config(cfg); }
{ auto cfg = _t.config(); cfg.pin_cs = 33; cfg.offset_rotation = 2; _t.config(cfg); }`, { chip: "ESP32" });
  assert.deepEqual(r.board.panel.rotation, { mirror_x: true });
});

test("TFT_eSPI: a Raspberry Pi type ILI9486 is read as an ILI9486 and not inverted, another SPI one is", () => {
  const got = (...lines) => { const p = tft(...lines); return [p.controller, p.invert]; };
  assert.deepEqual(got("#define ILI9486_DRIVER"), ["ILI9486", true]);
  assert.deepEqual(got("#define ILI9486_DRIVER", "#define RPI_DISPLAY_TYPE"), ["ILI9486", false]);
  assert.deepEqual(got("#define RPI_DRIVER", "#define ILI9486_DRIVER"), ["ILI9486", false]);
  assert.deepEqual(got("#define ILI9486_DRIVER", "#define RPI_DRIVER"), ["ILI9486", false]);
  assert.deepEqual(got("#define RPI_ILI9486_DRIVER"), ["ILI9486", false]);
});

const preset = (model, ...lines) => importBoard(["esp32: {board: esp32dev}", "spi: {clk_pin: 14, mosi_pin: 13}", "display:", "  - platform: mipi_spi", `    model: ${model}`, ...lines.map((l) => `    ${l}`)].join("\n"));

test("ESPHome: a board preset gives the controller and the pins the file leaves out, marked uncertain; a stated pin wins", () => {
  const r = preset("ESP32-2432S028-9342", "dc_pin: 4");
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.deepEqual([r.board.panel.controller, r.board.panel.pins.cs, r.board.panel.pins.dc, r.board.panel.width], ["ILI9342", 15, 4, 320]);
  assert.ok(r.uncertain.some((u) => u.path === "panel.pins.cs") && !r.uncertain.some((u) => u.path === "panel.pins.dc"));
  assert.deepEqual(preset("LANBON-L8").board.panel.pins.rst, 18);
});

test("ESPHome: a preset's pin passes the pin rule like a stated one", () => {
  const text = (chip) => `esp32: {variant: ${chip}}\nspi: {clk_pin: 4, mosi_pin: 5}\ndisplay: [{platform: mipi_spi, model: M5CORE}]`;
  assert.ok(importBoard(text("esp32s3")).errors.some((e) => e.code === "pin-refused"));   // GPIO 33 and 27
});

test("ESPHome: a board whose screen a power chip supplies is refused, whatever pins its preset states", () => {
  assert.ok(preset("M5CORE2").errors.some((e) => e.code === "power-chip"));
});

test("ESPHome: a screen with an enable pin is refused, whether the file or the preset states the pin", () => {
  const refused = (r) => r.ok === false && r.errors.some((e) => e.code === "enable-pin");
  assert.ok(refused(preset("T-DISPLAY-S3-AMOLED-PLUS")));
  assert.ok(refused(preset("ILI9341", "dimensions: 240x320", "cs_pin: 15", "dc_pin: 4", "enable_pin: 21")));
  assert.ok(!preset("ILI9341", "dimensions: 240x320", "cs_pin: 15", "dc_pin: 4").errors.some((e) => e.code === "enable-pin"));
});

test("ESPHome: a preset's bus decides where the file states none, and the preset's name is kept", () => {
  for (const [model, bus] of [["JC3248W535", "qspi"], ["T-DISPLAY-S3", "i80"]]) {
    const r = preset(model);
    assert.equal(r.board.panel.interface, bus);
    assert.ok(!r.errors.some((e) => e.code === "pin-missing" && /: a spi display/.test(e.message)), JSON.stringify(r.errors));
  }
  for (const model of ["M5CORE2", "JC3248W535", "ESP32-2432S028-9342"]) assert.equal(preset(model).hint.model, model);
});

test("ESPHome: a preset without a controller stays named as the preset", () => {
  assert.equal(preset("T-DISPLAY-S3-AMOLED-PLUS").board.panel.controller, "T-DISPLAY-S3-AMOLED-PLUS");
});

test("Tasmota: an empty field is the template's pin like *, never GPIO 0", () => {
  const r = importBoard(":H,ILI9341,240,320,16,SPI,1,,,,,,,*,16\n:S,2,1,1,0,40,20\n#\n", { chip: "ESP32" }), pins = r.board.panel.pins;
  for (const role of ["cs", "sck", "mosi", "dc", "backlight", "rst"]) assert.equal(pins[role], "unknown", role);
  assert.equal(r.ok, false);
  const rgb = importBoard(":H,ST7701,480,480,16,RGB,18,17,16,21,38,,,,,,,,,4,5,6,7,15,8,20,3,12\n#\n", { chip: "ESP32-S3" });
  assert.ok(!rgb.board.panel.pins.data.includes(0) && rgb.errors.some((e) => e.code === "data-missing"));
});

test("ESPHome: a screen whose reset or backlight hangs on an expander is refused, a native one is not", () => {
  const file = (reset, light) => importBoard(`esp32:
  variant: esp32s3
spi:
  clk_pin: 10
  mosi_pin: 11
display:
  - platform: ili9xxx
    model: ST7789V
    dimensions: 240x320
    cs_pin: 46
    dc_pin: 4
    reset_pin: ${reset}
output:
  - platform: ledc
    id: lamp
    pin: ${light}
light:
  - platform: monochromatic
    output: lamp
`);
  const said = (r) => r.errors.filter((e) => e.code === "expander-pin").map((e) => e.what);
  assert.deepEqual(said(file(5, 38)), []);
  assert.deepEqual(said(file("{ch422g: hub, number: 3}", 38)), ["rst"]);
  assert.deepEqual(said(file(5, "{pcf8574: hub, number: 1}")), ["backlight"]);
  assert.deepEqual(said(file("{number: 5, inverted: true}", 38)), []);
});

const lgfx = (panel, offset, extra = "") => importBoard(`lgfx::Panel_${panel} _p; lgfx::Bus_SPI _b;
{ auto cfg = _b.config(); cfg.pin_sclk = 14; cfg.pin_mosi = 13; cfg.pin_dc = 2; _b.config(cfg); }
{ auto cfg = _p.config(); cfg.pin_cs = 15; cfg.offset_rotation = ${offset}; ${extra} _p.config(cfg); }`, { chip: "ESP32" });
const unsure = (r, path) => r.uncertain.some((u) => u.path === path);

test("LovyanGFX: the panel's offset_rotation turns it by Panel_LCD's table, and an odd one draws across the glass", () => {
  const r = lgfx("ST7789", 1, "cfg.panel_width = 240; cfg.panel_height = 320;"), p = r.board.panel;
  assert.deepEqual([p.rotation, p.width, p.height], [{ swap_xy: true, mirror_x: true }, 320, 240]);
  assert.ok(unsure(r, "panel.rotation"));   // the sketch may turn it further
  assert.deepEqual(lgfx("ST7789", 2).board.panel.rotation, { mirror_x: true, mirror_y: true });
  assert.deepEqual([lgfx("ILI9341", 3).board.panel.width, lgfx("ILI9341", 3).board.panel.height], [320, 240]);
  // Classes with turning bits of their own, and an offset that is no number: reported, never guessed.
  for (const [panel, offset] of [["ILI9481", 1], ["GC9D01", 1], ["ST7789", "TURN"]]) {
    const own = lgfx(panel, offset);
    assert.equal(own.board.panel.rotation, undefined);
    assert.ok(own.unmapped.some((u) => /offset_rotation$/.test(u.path)), panel);
  }
});

test("a picture value nobody states is marked, whatever the format; a stated one is not", () => {
  const r = lgfx("ILI9481", 0, "cfg.invert = false; cfg.rgb_order = false;");   // Panel_ILI9481 turns by bits of its own
  assert.deepEqual([unsure(r, "panel.rotation"), unsure(r, "panel.invert"), unsure(r, "panel.rgb_order")], [true, false, false]);
  const st = importBoard("#define ST7735_DRIVER\n#define TFT_MOSI 13\n#define TFT_SCLK 14\n#define TFT_CS 15\n#define TFT_DC 2\n#define TFT_WIDTH 128\n#define TFT_HEIGHT 160", { chip: "ESP32" });
  assert.deepEqual([st.board.panel.rgb_order, unsure(st, "panel.rgb_order"), unsure(st, "panel.invert")], [undefined, true, true]);
  const y = importBoard("esp32: {board: esp32dev}\nspi: {clk_pin: 18, mosi_pin: 23}\ndisplay: [{platform: ili9xxx, model: ILI9341, cs_pin: 14, dc_pin: 27, invert_colors: false, color_order: rgb, transform: {swap_xy: false, mirror_x: false, mirror_y: false}}]");
  assert.deepEqual(y.uncertain.filter((u) => /invert|rgb_order|rotation/.test(u.path)), []);
});

test("a library's rotation 0 that turns nothing is marked like one that does", () => {
  assert.ok(unsure(lgfx("ST7789", 0), "panel.rotation"));
});

const uni = (...lines) => importBoard([":H,ST7789,170,320,16,SPI,3,10,12,13,11,14,1,*,40", ...lines, "#"].join("\n"), { chip: "ESP32-S3" });
test("Tasmota: :r picks the rotation the screen starts with, and the first command of :i is sent last", () => {
  const at = [":0,C0,23,00,00", ":1,A0,00,23,01", ":2,08,23,00,02"], on = [":I", "01,A0", "21,80"];
  const turned = uni(...on, ...at, ":i,20,21", ":r,1"), p = turned.board.panel;
  assert.deepEqual([p.rotation, p.width, p.height, p.rgb_order, p.invert], [{ swap_xy: true, mirror_y: true }, 320, 170, "rgb", false]);
  assert.ok(unsure(turned, "panel.invert") && unsure(turned, "panel.rotation"));
  assert.equal(uni(...on, ...at, ":i,21,20").board.panel.invert, true);
  assert.equal(uni(...on, ...at).board.panel.invert, true);
  assert.equal(uni(":I", "01,A0", ...at).board.panel.invert, false);
  assert.deepEqual(uni(...on, ...at, ":r,2").board.panel.rgb_order, "bgr");
  assert.ok(uni(...on, ":r,1").unmapped.some((u) => u.path === ":r"));
});

test("ESPHome: rpi_dpi_rgb does nothing with invert_colors, so it is reported and not taken", () => {
  const pins = (n, from) => `[${Array.from({ length: n }, (_, i) => from + i).join(", ")}]`;
  const r = importBoard(`esp32: {variant: esp32s3}\ndisplay: [{platform: rpi_dpi_rgb, invert_colors: true, dimensions: {width: 800, height: 480}, de_pin: 40, hsync_pin: 39, vsync_pin: 41, pclk_pin: 42, data_pins: {red: ${pins(5, 1)}, green: ${pins(6, 6)}, blue: ${pins(5, 12)}}}]`);
  assert.equal(r.board.panel.invert, undefined);
  assert.ok(r.unmapped.some((u) => /invert_colors$/.test(u.path)));
});

test("ESPHome: a file from before invert_colors was required gets what its model did by itself, marked", () => {
  const old = (platform, model) => importBoard(`esp32: {board: esp32dev}\nspi: {clk_pin: 18, mosi_pin: 23}\ndisplay: [{platform: ${platform}, model: ${model}, cs_pin: 14, dc_pin: 27}]`);
  const got = (r) => [r.board.panel.rgb_order, r.board.panel.invert, unsure(r, "panel.invert")];
  assert.deepEqual(got(old("ili9341", "M5Stack")), ["bgr", true, true]);
  assert.deepEqual(got(old("ili9341", "TFT 2.4")), ["bgr", false, true]);
  assert.deepEqual(got(old("ili9xxx", "M5CORE")), ["bgr", true, true]);
  assert.equal(old("ili9xxx", "ILI9488").board.panel.invert, undefined);   // the versions disagree
});

test("Tasmota: :H is the size at rotation 0 whatever its byte turns, and only an odd :r swaps it", () => {
  const size = (...lines) => { const p = importBoard([":H,ST7796,480,320,16,SPI,3,10,12,13,11,14,1,*,40", ...lines, "#"].join("\n"), { chip: "ESP32-S3" }).board.panel; return [p.width, p.height, !!p.rotation?.swap_xy]; };
  const at = [":0,28,00,00,00", ":1,88,00,00,00", ":2,E8,00,00,00"];
  assert.deepEqual(size(...at), [480, 320, true]);
  assert.deepEqual(size(...at, ":r,1"), [320, 480, false]);
  assert.deepEqual(size(...at, ":r,2"), [480, 320, true]);
});

test("ESPHome: mipi_spi turns in the controller, from the size and mirroring before the turn", () => {
  const at = (rotation, more = "", model = "ST7789V") => preset(model, "cs_pin: 12", "dc_pin: 6", "invert_colors: true", "dimensions: {width: 135, height: 240}", `rotation: ${rotation}`, more);
  const got = (r) => [r.board.panel.width, r.board.panel.height, r.board.panel.rotation];
  assert.deepEqual(got(at(90)), [240, 135, { swap_xy: true, mirror_x: true }]);
  assert.deepEqual(got(at("180\u00b0")), [135, 240, { mirror_x: true, mirror_y: true }]);
  assert.deepEqual(got(at(270)), [240, 135, { swap_xy: true, mirror_y: true }]);
  assert.deepEqual(got(at(0)), [135, 240, undefined]);
  assert.deepEqual(got(at(90, "transform: {swap_xy: true, mirror_x: true, mirror_y: false}")), [240, 135, undefined]);
  assert.ok(unsure(at(90), "panel.rotation"));
  // Turned in software, or by a value that cannot be read: reported, and the orientation marked.
  for (const r of [at(90, "transform: disabled"), at("${turn}"), at(90, "", "PICO-RESTOUCH-LCD-3.5")]) {
    assert.deepEqual([r.board.panel.width, unsure(r, "panel.rotation"), r.unmapped.some((u) => /\.rotation$/.test(u.path))], [135, true, true]);
  }
});

test("PlatformIO: the last inversion command of the file's own init list counts", () => {
  const board = (cmds) => importBoard(JSON.stringify({ build: { mcu: "esp32", extra_flags: ["'-D DISPLAY_ILI9341_SPI'", "'-D DISPLAY_WIDTH=240'", "'-D DISPLAY_HEIGHT=320'", `'-D ILI9341_DEV_CONFIG_VENDOR_CONFIG={${cmds}}'`] } }), { format: "platformio" });
  assert.equal(board("{.cmd=0xF7,.data={0x20}},{.cmd=0x21}").board.panel.invert, true);
  assert.equal(board("{.cmd=0x21},{.cmd=0x20}").board.panel.invert, false);
  assert.equal(board("{.cmd=0xF7,.data={0x21}}").board.panel.invert, false);
});

test("ESPHome: LVGL's rotation turns a mipi_spi screen in the controller like the display's own", () => {
  const at = (model, lvgl, top = "", more = "") => importBoard(`${top}esp32: {variant: esp32s3}\nspi: {clk_pin: 4, mosi_pin: 5}\ndisplay: [{id: main, platform: mipi_spi, model: ${model}, bus_mode: single, cs_pin: 12, dc_pin: 6, invert_colors: true, dimensions: {width: 320, height: 480}, transform: {swap_xy: true, mirror_x: false, mirror_y: true}${more}}]\nlvgl: ${lvgl}`);
  const got = (r) => [r.board.panel.width, r.board.panel.height, r.board.panel.rotation], turned = [480, 320, { mirror_x: true, mirror_y: true }], still = [320, 480, { swap_xy: true, mirror_y: true }];
  const template = '{rotation: "${rotation | default(\\"90\\")}"}';
  for (const r of [at("ST7796", "{rotation: 90}"), at("ST7796", template), at("ST7796", "[{displays: other, rotation: 0}, {displays: main, rotation: 90}]")]) {
    assert.deepEqual(got(r), turned);
    for (const key of ["width", "height", "rotation"]) assert.ok(unsure(r, `panel.${key}`), key);
  }
  assert.deepEqual(got(at("ST7796", template, "substitutions: {rotation: 0}\n")), still);
  assert.deepEqual(got(at("ST7796", "{rotation: 90}", "", ", rotation: 0")), still);   // the display's own word goes first
  // Turned in software: the AXS15231 cannot swap its axes, so the controller stays as it is.
  assert.deepEqual(got(at("AXS15231", "{rotation: 90}")), still);
  // A value nobody can read: nothing is turned, and size and orientation are both marked.
  const open = at("ST7796", '{rotation: "${turn}"}');
  assert.deepEqual(got(open), still);
  for (const key of ["width", "height", "rotation"]) assert.ok(unsure(open, `panel.${key}`), key);
});

test("ESPHome: a size after a turn onto its side is marked, one after a half turn is not", () => {
  const at = (rotation) => preset("ST7789V", "cs_pin: 12", "dc_pin: 6", "dimensions: {width: 280, height: 240}", `rotation: ${rotation}`);
  assert.deepEqual([at(270).board.panel.width, unsure(at(270), "panel.width"), unsure(at(270), "panel.height")], [240, true, true]);
  assert.deepEqual([at(180).board.panel.width, unsure(at(180), "panel.width")], [280, false]);
});
