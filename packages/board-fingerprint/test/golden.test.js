// The golden records (fixtures/golden/): the probe's host build per board profile, its fp_host build (record v4 with the race),
// and a recorded DEV run. The parser reads every fp line with no warning, and inventoryFromRecord carries every pin, I2C pair,
// decay value, the adc block and the race. A v4 decay or race holds no negative number, and a pin decayEligible names that the
// decay leaves out is derived as no crossing in every phase. @req HW-34 @req HW-96
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import * as bf from "../index.js";
import { inventoryFromRecord } from "../rank.js";

const DIR = new URL("../fixtures/golden/", import.meta.url);
const files = readdirSync(DIR).filter((name) => name.endsWith(".console")).sort();
const millivolts = (value) => (Number.isInteger(value) ? value : -1);

test("the golden records are the four host profiles, the fp_host build and the recorded classic", () => {
  assert.deepEqual(files, ["dev-35984978-esp32-classic.console", "fp_esp32_classic.console", "fp_expander_s3.console", "fp_gt911_s3.console",
    "fp_host_v4_s3.console", "fp_t_display_s3.console"]);
});

for (const file of files) {
  test(`${file}: every fp line parses with no warning and reaches the inventory whole`, () => {
    const text = readFileSync(new URL(file, DIR), "utf8");
    const lines = text.split("\n").filter((line) => line.includes('{"t":"fp"'));
    const session = bf.sessionFromTranscript(text);
    assert.ok(lines.length > 0);
    assert.equal(session.malformed, 0);
    assert.equal(session.records.length, lines.length);
    for (const entry of session.records) assert.deepEqual(entry.warnings, []);
    for (const line of lines) {
      const record = JSON.parse(line), inventory = inventoryFromRecord(record);
      const pins = record.pins ? bf.parsePins(record.pins) : {}, decay = record.decay ? bf.parseDecayPins(record.decay.pins, record.v) : {};
      assert.deepEqual(Object.keys(inventory.pins), Object.keys(pins));
      for (const [gpio, pin] of Object.entries(pins)) {
        const held = inventory.pins[gpio];
        assert.equal(typeof held.state, "string", `${gpio} state`);
        assert.deepEqual([held.mv_up, held.mv, held.mv_both, held.spread], [pin.mv_up, pin.mv_dn, pin.mv_both, pin.spread].map(millivolts), `${gpio} millivolts`);
        assert.deepEqual(held.decay, decay[gpio] ?? null, `${gpio} decay`);
      }
      const { pins: _pins, ...settings } = record.decay ?? {};
      assert.deepEqual(inventory.decay, record.decay ? { ...settings, cpu_mhz: record.cpu_mhz, temp_dc: record.temp_dc } : null);
      assert.deepEqual(inventory.adc, record.adc ?? null);
      assert.deepEqual(inventory.race, record.race ?? null);
      if (record.v === 4) assert.doesNotMatch(JSON.stringify([record.decay ?? null, record.race ?? null]), /-\d/, "a v4 decay or race holds a code");
      if (record.v === 4 && record.decay) {
        const classes = bf.decayClass(record);
        for (const gpio of bf.decayEligible(record)) if (!(String(gpio) in decay)) assert.equal(classes[gpio], "hnn", `${gpio} crossed nowhere`);
      }
      assert.equal(inventory.i2c.length, (record.i2c ?? []).length);
      for (const pair of record.i2c ?? []) {
        const held = inventory.i2c.find((scan) => scan.sda === pair.sda && scan.scl === pair.scl);
        assert.ok(held, `${pair.sda}/${pair.scl}`);
        assert.deepEqual(held.a, [...pair.a].sort());
        assert.deepEqual(held.id, pair.id ?? {});
      }
    }
  });
}
