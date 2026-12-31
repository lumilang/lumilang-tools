// @req HW-40. A C header is read one #if branch at a time: pins of different boards are never mixed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { importBoard } from "../src/index.js";

const PINS = "#define ILI9341_DRIVER\n#define TFT_MOSI 13\n#define TFT_SCLK 14\n#define TFT_DC 2\n";
const imp = (text, chip = "ESP32") => importBoard(text, { chip, format: "tft_espi" });
const codes = (r) => r.errors.map((e) => e.code);

test("a header that chooses between boards by a name it does not set is refused, naming it", () => {
  const r = imp(`${PINS}#if defined(BOARD_A)\n#define TFT_RST -1\n#define TFT_BL 27\n#else\n#define TFT_RST 12\n#define TFT_BL 21\n#endif\n`);
  assert.deepEqual(codes(r), ["several-boards"]);
  assert.match(r.errors[0].message, /BOARD_A/);
  assert.equal(r.ok, false);
});

test("a choice the header or the chip settles is followed", () => {
  const own = imp(`#define BOARD 2\n${PINS}#if BOARD == 1\n#define TFT_CS 5\n#elif BOARD == 2\n#define TFT_CS 15\n#endif\n`);
  assert.equal(own.ok, true);
  assert.equal(own.board.panel.pins.cs, 15);
  const chip = `${PINS}#ifdef CONFIG_IDF_TARGET_ESP32S3\n#define TFT_CS 10\n#else\n#define TFT_CS 15\n#endif\n`;
  assert.equal(imp(chip).board.panel.pins.cs, 15);
  assert.equal(imp(chip, "ESP32-S3").board.panel.pins.cs, 10);
  assert.equal(imp(`#if defined(ESP32)\n${PINS}#elif defined(ARDUINO_ARCH_ESP8266)\n#define TFT_CS 4\n#endif\n`).ok, true);
});

test("an include guard and the header's own default are no choice", () => {
  const r = imp(`#ifndef SETUP_H\n#define SETUP_H\n${PINS}#ifndef TFT_CS\n#define TFT_CS 15\n#endif\n#endif\n`);
  assert.deepEqual(r.errors, []);
  assert.equal(r.board.panel.pins.cs, 15);
});

test("a choice that leaves the wiring alone does not refuse the file", () => {
  const r = imp(`${PINS}#ifdef FAST\n#define SPI_FREQUENCY 80000000\n#else\n#define SPI_FREQUENCY 40000000\n#endif\n`);
  assert.deepEqual(r.errors, []);
  assert.equal(r.board.panel.timing.freq_write_hz, 40e6);
  assert.ok(r.warnings.some((w) => w.code === "header-choice" && /FAST/.test(w.message)));
});

test("LovyanGFX: classes chosen by a name the file does not set are not mixed", () => {
  const cls = (cs) => `lgfx::Panel_ILI9341 _p; lgfx::Bus_SPI _b;
{ auto cfg = _b.config(); cfg.pin_sclk = 14; cfg.pin_mosi = 13; cfg.pin_dc = 2; _b.config(cfg); }
{ auto cfg = _p.config(); cfg.pin_cs = ${cs}; _p.config(cfg); }`;
  assert.equal(importBoard(cls(15), { chip: "ESP32" }).ok, true);
  assert.ok(codes(importBoard(`#ifdef SMALL\n${cls(15)}\n#else\n${cls(5)}\n#endif`, { chip: "ESP32" })).includes("several-boards"));
});

const boards = (first, second) => `${PINS}${first}\n#define TFT_CS 5\n${second}\n#define TFT_CS 15\n#endif\n`;

test("a branch no reading reaches refuses the file, whatever the condition looks like", () => {
  for (const text of [
    "#define BOARD_X 1\n#define BOARD_Y 2\n" + boards("#if BOARD == BOARD_X", "#elif BOARD == BOARD_Y"),
    boards("#if BOARD > 3", "#elif BOARD == 1"),
    `${PINS}#define TFT_CS 5\n#if defined(A) && defined(B)\n#undef TFT_CS\n#define TFT_CS 15\n#endif\n`,
    `${PINS}#define TFT_CS 5\n#if (BOARD % 2) == 1\n#undef TFT_CS\n#define TFT_CS 15\n#endif\n`,
    "#if defined(A) && defined(B)\n#define MODE 2\n#else\n#define MODE 1\n#endif\n" + boards("#if MODE == 2", "#else"),
    "#if __has_include(<x.h>)\n#define MODE 2\n#else\n#define MODE 1\n#endif\n#define KIND MODE\n" + boards("#if KIND == 2", "#else"),
    PINS + Array.from({ length: 80 }, (_, i) => `#ifdef B${i}\n#define SPEED ${i}\n#endif\n`).join(""),
  ]) assert.ok(codes(imp(text)).includes("several-boards"), text);
});

test("the header's own default choice, and a display only one name brings, are said", () => {
  const own = imp("#ifndef BOARD\n#define BOARD 1\n#endif\n" + boards("#if BOARD == 1", "#else"));
  assert.equal(own.board.panel.pins.cs, 5);
  assert.ok(own.warnings.some((w) => w.code === "header-default" && /BOARD/.test(w.message)));
  const second = (inner) => imp(`#ifndef BOARD\n#define BOARD 1\n#endif\n#if BOARD == 1\n${inner}\n#else\n#define MODE 2\n#endif\n` + boards("#if MODE == 2", "#else"));
  const through = second("#define MODE 1");
  assert.equal(through.board.panel.pins.cs, 15);
  assert.ok(through.warnings.some((w) => w.code === "header-default" && /BOARD/.test(w.message)));
  assert.ok(codes(second("#if defined(A) && defined(B)\n#define MODE 2\n#else\n#define MODE 1\n#endif")).includes("several-boards"));
  assert.ok(codes(imp("#if defined(A) && defined(B)\n#define MODE 2\n#endif\n#ifndef MODE\n#define MODE 1\n#endif\n" + boards("#if MODE == 2", "#else"))).includes("several-boards"), "a default does not settle an open name");
  const one = imp(`#ifdef WITH_TFT\n${PINS}#endif\n`);
  assert.equal(one.ok, true);
  assert.ok(one.warnings.some((w) => w.code === "header-assumed" && /WITH_TFT/.test(w.message)));
});
