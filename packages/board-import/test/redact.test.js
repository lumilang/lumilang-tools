// @req HW-40. An import result goes to telemetry: no credential, URL or address from the input survives into it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { imp, fixture } from "./helpers.js";
import { redact, redactDeep, secretKey } from "../src/redact.js";
import { importBoard, toBoardYaml } from "../src/index.js";

const SECRETS = ["hQ3m0dYk7f1vP2xR9sT4uW6zA8bC0eG2iK4mO6qS8uU=", "ota-hunter2-ota", "HomeNet-5G", "correct horse battery staple",
  "192.0.2.40", "192.0.2.1", "198.51.100.7", "s3cr3t-mqtt", "example.com", "owner@", "abc123", "mqtt://"];

test("the inline-secrets fixture leaves nothing behind, in the result or its YAML", () => {
  const r = imp("esphome/guition-4848s040-secrets.yaml", { uartConsole: true });
  const out = JSON.stringify(r) + toBoardYaml(r.board);
  for (const s of SECRETS) assert.ok(!out.includes(s), `leaked ${s}`);
  assert.ok(r.provenance.ignored.includes("wifi") && r.provenance.ignored.includes("mqtt") && r.provenance.ignored.includes("api"));
  assert.match(r.hint.friendly_name, /\[url\]/);
  // Same board, same import: the secrets change the hash and nothing else.
  const clean = imp("esphome/guition-4848s040.yaml", { uartConsole: true });
  assert.deepEqual({ ...r.board, import: null, name: null, id: null }, { ...clean.board, import: null, name: null, id: null });
  assert.notEqual(r.provenance.input_sha256, clean.provenance.input_sha256);
});

test("no fixture's raw text is kept: every string in a result is short and none is a line of the input", () => {
  for (const f of ["esphome/cyd-2432s028r.yaml", "openhasp/esp32-terminal.ini", "platformio/esp32-2432S028R.json", "lovyangfx/cyd-LovyanGFX_CYD_Settings.h"]) {
    const text = fixture(f), r = importBoard(text);
    const strings = JSON.stringify(r).match(/"(?:[^"\\]|\\.)*"/g) || [];
    for (const s of strings) assert.ok(s.length <= 160, `${f}: ${s.slice(0, 40)}...`);
    const lines = new Set(text.split("\n").map((l) => l.trim()).filter((l) => l.length > 24));
    for (const s of strings) assert.ok(!lines.has(JSON.parse(s).trim()), `${f}: kept a whole input line`);
  }
});

test("redact: keys by word, values by shape", () => {
  for (const k of ["password", "wifi", "api_key", "ota", "ssid", "mqtt.broker", "apiKey", "static_ip", "TOKEN"]) assert.ok(secretKey(k), k);
  for (const k of ["rotation", "DISPLAY_SOFTWARE_ROTATION", "data_pins", "keyboard_pin", "hsync_pulse_width", "monkey"]) assert.ok(!secretKey(k), k);
  assert.equal(redact("see http://192.0.2.1/x?token=1"), "see [url]");
  assert.equal(redact("ip 203.0.113.232:80 mac 02:00:00:aa:bb:cc"), "ip [ip] mac [mac]");
  assert.equal(redact("password: hunter2"), "password: [redacted]");
  assert.equal(redact("!secret wifi_password"), "!secret [redacted]");
  assert.deepEqual(redactDeep({ wifi: { ssid: "x" }, pin: 4, name: "user80305c@example.invalid" }), { wifi: "[redacted]", pin: 4, name: "[email]" });
});

test("an unparsable or foreign input still says nothing about its text", () => {
  const r = importBoard("wifi:\n  password: hunter2\n");
  assert.ok(!JSON.stringify(r).includes("hunter2"));
});
