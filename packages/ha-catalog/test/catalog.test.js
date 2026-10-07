import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { catalog, serviceAllowed, isSafety } from "../index.js";

const D = catalog.domains;

test("the catalog is valid JSON stamped with an HA version and the source it came from", () => {
  JSON.parse(readFileSync(new URL("../ha-catalog.json", import.meta.url), "utf8"));
  assert.match(catalog.ha_version, /^\d{4}\.\d+\.\d+/);
  assert.match(catalog.source.sha256, /^[0-9a-f]{64}$/);
  assert.equal(catalog.schema, 1);
  for (const name of ["cover", "light", "climate", "media_player", "switch", "fan", "lock", "alarm_control_panel",
    "binary_sensor", "sensor", "number", "select", "button", "valve", "vacuum", "water_heater", "humidifier",
    "lawn_mower", "siren", "event", "update", "camera", "scene", "script", "input_boolean"]) {
    assert.ok(D[name], `domain ${name}`);
    assert.ok(D[name].states && D[name].safety, `${name} has states and safety`);
  }
});

test("every feature name a service or field names is a bit of the domain's feature enum", () => {
  for (const [name, d] of Object.entries(D)) {
    const flags = d.features?.flags ?? {};
    for (const [sname, s] of Object.entries(d.services ?? {})) {
      const sets = [...(s.requires_features ?? []), ...(s.target?.supported_features ?? []),
        ...Object.values(s.fields ?? {}).flatMap((f) => f.supported_features ?? [])];
      for (const f of sets.flat()) assert.ok(f in flags, `${name}.${sname}: ${f}`);
    }
  }
});

test("cover: set_cover_position needs SET_POSITION (bit 4) and takes a position of 0-100", () => {
  const c = D.cover;
  assert.equal(c.features.flags.SET_POSITION, 4);
  assert.deepEqual(c.services.set_cover_position.requires_features, [["SET_POSITION"]]);
  assert.deepEqual(c.services.set_cover_position.target.supported_features, [["SET_POSITION"]]);
  assert.equal(c.services.set_cover_position.fields.position.required, true);
  assert.deepEqual(c.services.toggle.requires_features, [["CLOSE", "OPEN"]]);
  assert.equal(c.attributes.current_position.min, 0);
  assert.equal(c.attributes.current_position.max, 100);
  assert.deepEqual(c.states.values, ["closed", "closing", "open", "opening"]);
  assert.ok(serviceAllowed("cover", "set_cover_position", 1 | 2 | 4));
  assert.ok(!serviceAllowed("cover", "set_cover_position", 1 | 2));
  assert.ok(!serviceAllowed("cover", "toggle", 1));
});

test("light, climate, sensor: attributes, modes and units come through", () => {
  assert.equal(D.light.attributes.brightness.max, 255);
  assert.equal(D.light.attributes.color_temp_kelvin.type, "int");
  assert.ok(D.climate.states.values.includes("heat_cool"));
  assert.ok(D.climate.attributes.hvac_modes);
  assert.ok(D.sensor.device_classes.temperature.units.includes("°C"));
  assert.equal(D.sensor.device_classes.temperature.numeric, true);
  assert.ok(D.sensor.state_classes.includes("total_increasing"));
  assert.equal(D.binary_sensor.device_classes.door.name, "Door");
});

test("safety: lock, alarm, siren and valve always; garage, gate and door covers only; blinds never", () => {
  for (const d of ["lock", "alarm_control_panel", "siren", "valve"]) assert.equal(D[d].safety.level, "always");
  assert.ok(isSafety("lock", undefined));
  assert.ok(isSafety("valve", "water") && isSafety("valve", "gas"));
  for (const dc of ["garage", "gate", "door"]) assert.ok(isSafety("cover", dc), dc);
  assert.ok(!isSafety("cover", "blind"));
  assert.ok(!isSafety("cover", undefined));
  assert.ok(!isSafety("light", undefined));
});
