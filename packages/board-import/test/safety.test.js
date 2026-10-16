// @req HW-40. No imported board drives a pin the chip keeps; parity with logic.c is display-fleet's gate.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { judgePin, pinReserved, reservedTable } from "../src/safety.js";
import { sha256 } from "../src/sha256.js";
import { importBoard } from "../src/index.js";
import { fixture } from "./helpers.js";

test("pl_pin_reserved's rows", () => {
  for (const g of [6, 7, 8, 9, 10, 11, 1, 3, 20, 24, 28, 31, 34, 39]) assert.ok(pinReserved("ESP32", 0, g), `ESP32 ${g}`);
  for (const g of [0, 2, 4, 5, 12, 13, 14, 15, 16, 17, 21, 33]) assert.ok(!pinReserved("ESP32", 0, g), `ESP32 ${g}`);
  assert.ok(pinReserved("ESP32", 2, 16) && pinReserved("ESP32", 4, 17));
  for (const g of [19, 20, 22, 26, 32, 37, 43, 44, 49]) assert.ok(pinReserved("ESP32-S3", 0, g), `S3 ${g}`);
  for (const g of [0, 3, 21, 38, 45, 46, 47, 48]) assert.ok(!pinReserved("ESP32-S3", 0, g), `S3 ${g}`);
  for (const g of [14, 24, 37, 38, 54, 55]) assert.ok(pinReserved("ESP32-P4", 0, g), `P4 ${g}`);
  for (const g of [34, 35, 36]) assert.ok(!pinReserved("ESP32-P4", 0, g), `P4 strap ${g}`);
  assert.deepEqual(Object.keys(reservedTable()), ["ESP32", "ESP32-S2", "ESP32-S3", "ESP32-P4"]);
});

test("judgePin: input-only pads for inputs, native USB only over a UART console, straps warned", () => {
  assert.equal(judgePin("ESP32", 36, {}).ok, false);
  assert.equal(judgePin("ESP32", 36, { input: true }).ok, true);
  assert.equal(judgePin("ESP32-S3", 19, {}).ok, false);
  assert.equal(judgePin("ESP32-S3", 19, { uartConsole: true }).ok, true);
  assert.match(judgePin("ESP32-S3", 46, {}).warn || "", /strapping/);
  assert.equal(judgePin("ESP32", 45, {}).ok, false, "past the chip's last GPIO");
  assert.equal(judgePin(null, 9, {}).ok, false, "an unknown chip is held to every chip's reservations");
});

test("a source naming a flash pin imports with that pin unknown and the import refused", () => {
  const src = fixture("tft_espi/cyd-User_Setup.h").replace("#define TFT_DC    2", "#define TFT_DC    7");
  const r = importBoard(src, { chip: "ESP32" });
  assert.equal(r.board.panel.pins.dc, "unknown");
  assert.equal(r.ok, false);
  assert.deepEqual(r.refused.map((x) => [x.path, x.board_path, x.gpio]), [["TFT_DC", "panel.pins.dc", 7]]);
  // The device's own chip wins over the source's.
  const s3 = importBoard(fixture("esphome/cyd-2432s028r.yaml"), { chip: "ESP32-S3" });
  assert.ok(s3.warnings.some((w) => w.code === "chip-mismatch"));
  assert.ok(s3.refused.some((x) => x.gpio === 36 || x.gpio === 32 || x.gpio === 33 || x.gpio === 25), "S3 keeps 26-37");
});

test("sha256 matches node:crypto", () => {
  for (const s of ["", "abc", "ü€😀", "x".repeat(55), "y".repeat(56), "z".repeat(64), fixture("esphome/guition-4848s040.yaml")])
    assert.equal(sha256(s), createHash("sha256").update(s, "utf8").digest("hex"));
});
