/* The shared helpers, case by case: each has the JS call and the Python expression it ports. The display-fleet test runs the Python
 * side live while lumilang/examples/_house.py, _meter.py, _room.py and lumilang/components.py exist; test/fixtures/python-parity.json is
 * that Python side recorded, so this package's tests stand on their own. Delete both with the last Python module. */
import * as components from "../src/components.js";
import * as house from "../src/house.js";
import * as meter from "../src/meter.js";
import * as room from "../src/room.js";
import { tidy } from "../src/classes.js";
import { rng } from "../src/num.js";

/** @type {Array<{name: string, js: () => any, py: string}>} `py` is evaluated with h=_house, comp=components, meter=_meter, room=_room, tidy=_house.tidy; a value is written as the Python helpers take it (a condition as a bare expression, any other value as `h.calc(...)`, which is the string `{...}`) */
export const CASES = [
  { name: "axis_default", js: () => components.axis(6, { length: "80%" }), py: 'comp.axis(6, length="80%")' },
  { name: "axis_v", js: () => components.axis(4, { orientation: "v", tickLen: "3mm", style: "tick" }), py: 'comp.axis(4, orientation="v", tick_len="3mm", style="tick")' },
  { name: "dial", js: () => components.dial({ w: "30mm", h: "30mm", count: 12, id: "d", style: "ring" }), py: 'comp.dial(w="30mm", h="30mm", count=12, id="d", style="ring")' },
  { name: "dial_arc", js: () => components.dial({ w: 100, h: 100, count: 5, fromDeg: 180, toDeg: 360, inner: 30, outer: 44 }), py: "comp.dial(w=100, h=100, count=5, from_deg=180, to_deg=360, inner=30, outer=44)" },
  { name: "hand", js: () => components.hand({ w: "30mm", h: "30mm", value: { $: "v", min: 0, max: 100 }, length: 40, id: "hd", style: "needle" }), py: 'comp.hand(w="30mm", h="30mm", value={"$": "v", "min": 0, "max": 100}, length=40, id="hd", style="needle")' },
  { name: "tank_full", js: () => components.tank({ value: "tank_l", capacity: 2.5, w: "30mm", h: "30mm", points: 6, amplitude: 3, periodMs: 2000, id: "t", style: "gauge", waveStyle: "water" }), py: 'comp.tank(value="tank_l", capacity=2.5, w="30mm", h="30mm", points=6, amplitude=3, period_ms=2000, id="t", style="gauge", wave_style="water")' },
  { name: "tank_default", js: () => components.tank({ value: "lvl" }), py: 'comp.tank(value="lvl")' },
  { name: "tank_cap3", js: () => components.tank({ value: "lvl", capacity: 3 }), py: 'comp.tank(value="lvl", capacity=3)' },
  { name: "vu_meter", js: () => meter.vuMeter(), py: "meter.vu_meter()" },
  { name: "meter_consts", js: () => ({ LIT: meter.LIT, PULSE: meter.PULSE, ZONES: meter.ZONES, CLASSES: meter.CLASSES }), py: "{'LIT': meter.LIT, 'PULSE': meter.PULSE, 'ZONES': meter.ZONES, 'CLASSES': meter.CLASSES}" },
  { name: "room_state", js: () => room.state(), py: "room.state()" },
  { name: "room_state_args", js: () => room.state({ ceiling: 1, brightness: 10, position: 5, lamp: 1, tv: 1, sun: 0 }), py: "room.state(ceiling=1, brightness=10, position=5, lamp=1, tv=1, sun=0)" },
  { name: "room_scenes", js: () => room.SCENES, py: "room.SCENES" },
  { name: "room_extra", js: () => room.extra("room_iso"), py: "room.extra('room_iso')" },
  { name: "room_hides", js: () => room.hides("compact"), py: "room.hides('compact')" },
  { name: "room_tables", js: () => ({ PAINT: room.PAINT, HIT: room.HIT, ON: room.ON, VERB: room.VERB, SET: room.SET, ids: [room.BRIGHTNESS, room.POSITION, room.DAYLIGHT] }),
    py: "{'PAINT': room.PAINT, 'HIT': room.HIT, 'ON': room.ON, 'VERB': room.VERB, 'SET': room.SET, 'ids': [room.BRIGHTNESS, room.POSITION, room.DAYLIGHT]}" },
  { name: "house_classes", js: () => house.CLASSES, py: "h.CLASSES" },
  { name: "house_plain", js: () => house.house(), py: "h.house()" },
  { name: "house_pv", js: () => house.house("pv_power"), py: "h.house('pv_power')" },
  { name: "roof_y", js: () => [0, 3, 8, 15, 23, 31, 36, 50, 64, 69].map(house.roofY), py: "[h.roof_y(x) for x in (0, 3, 8, 15, 23, 31, 36, 50, 64, 69)]" },
  { name: "stage_rect", js: () => house.stage([{ type: "label", text: "a" }], false, { padding: "1mm" }), py: "h.stage([{'type': 'label', 'text': 'a'}], padding='1mm')" },
  { name: "stage_round", js: () => house.stage([{ type: "label", text: "a" }], true), py: "h.stage([{'type': 'label', 'text': 'a'}], on_round=True)" },
  { name: "pictograms", js: () => [house.sun(), house.moon(), house.inverter(), house.battery("soc"), house.battery("soc", 35), house.pylon(), house.plug()],
    py: "[h.sun(), h.moon(), h.inverter(), h.battery('soc'), h.battery('soc', 35), h.pylon(), h.plug()]" },
  { name: "heating_pictograms", js: () => [house.radiator("{r_heating == 1}"), house.cylinder("dhw", 20, 60, "{boost > 0}"), house.heatPump("action != 0", "{action != 3}", 150)],
    py: "[h.radiator('r_heating == 1'), h.cylinder('dhw', 20, 60, 'boost > 0'), h.heat_pump('action != 0', h.calc('action != 3'))]" },
  { name: "tile_plain", js: () => house.tile(house.plug(), [50, 50]), py: "h.tile(h.plug(), (50, 50))" },
  { name: "tile_hidden", js: () => house.tile(house.sun(), [8, 11], { cls: "h_sky", hidden: "{x <= 0}" }), py: "h.tile(h.sun(), (8, 11), cls='h_sky', hidden=h.calc('x <= 0'))" },
  { name: "tile_tap", js: () => house.tile(house.battery("soc"), [19, 47], { id: "b", cls: "h_key_r", checked: { $: "g" }, on: { tap: "x" } }), py: "h.tile(h.battery('soc'), (19, 47), 'b', cls='h_key_r', checked={'$': 'g'}, on={'tap': 'x'})" },
  { name: "station_plain", js: () => house.station([17, 55], house.inverter()), py: "h.station((17, 55), h.inverter())" },
  { name: "station_full", js: () => house.station([17, 85], house.battery("soc"), { id: "battery", below: house.word("x"), right: [house.reading("soc", "%", 0, 100, { step: 1 })], checked: { $: "g" }, on: { tap: "t" } }),
    py: "h.station((17, 85), h.battery('soc'), id_='battery', below=h.word('x'), right=[h.reading('soc', '%', 0, 100, step=1)], checked={'$': 'g'}, on={'tap': 't'})" },
  { name: "beside", js: () => house.beside([50, 14], house.tile(house.sun(), [0, 0], { cls: "h_sky" }), house.reading("pv", "kW", 0, 9.9)), py: "h.beside((50, 14), h.tile(h.sun(), (0, 0), cls='h_sky'), h.reading('pv', 'kW', 0, 9.9))" },
  { name: "link_across_fwd", js: () => house.link("l1", [17, 29], [17, 55], "pv_power", "warn"), py: "h.link('l1', (17, 29), (17, 55), 'pv_power', 'warn')" },
  { name: "link_across_back", js: () => house.link("l2", [86, 55], [52, 55], "grid_power", "cool"), py: "h.link('l2', (86, 55), (52, 55), 'grid_power', 'cool')" },
  { name: "link_down_two", js: () => house.link("l3", [50, 24], [50, 50], "pv_power", "warn", { steps: [0, 2.5], ms: 2400, beat: 200, thick: "2mm" }), py: "h.link('l3', (50, 24), (50, 50), 'pv_power', 'warn', steps=(0, 2.5), ms=2400, beat=200, thick='2mm')" },
  { name: "link_odd_mid", js: () => house.link("l4", [17, 55], [52, 55], "a - b", "accent"), py: "h.link('l4', (17, 55), (52, 55), 'a - b', 'accent')" },
  { name: "reading_word", js: () => [house.reading("v", "kW", -9.9, 9.9), house.reading("v", "%", 0, 100, { step: 1, at: [23, 68], hidden: "{v <= 0}" }), house.word("hi"), house.word("{k}", "h_num", [1, 2], { reserve: "Water" })],
    py: "[h.reading('v', 'kW', -9.9, 9.9), h.reading('v', '%', 0, 100, step=1, at=[23, 68], hidden=h.calc('v <= 0')), h.word('hi'), h.word(h.calc('k'), 'h_num', at=[1, 2], reserve='Water')]" },
  { name: "pipe_three", js: () => house.pipe([[26, 82], [26, 72]], "h_s_heat", "flow_rate / 4", "{p == 0}"), py: "h.pipe([[26, 82], [26, 72]], 'h_s_heat', 'flow_rate / 4', h.calc('p == 0'))" },
  { name: "pipe_bent", js: () => house.pipe([[79, 82], [79, 72], [40, 72], [40, 60]], "h_s_cool", "r", "{p == 0}", 2, 4), py: "h.pipe([[79, 82], [79, 72], [40, 72], [40, 60]], 'h_s_cool', 'r', h.calc('p == 0'), 2, 4)" },
  { name: "pipe_reverse", js: () => house.pipe([[10, 20], [10, 50], [90, 50], [90, 10], [60, 10]], "h_s_heat", "r", "{p == 0}"), py: "h.pipe([[10, 20], [10, 50], [90, 50], [90, 10], [60, 10]], 'h_s_heat', 'r', h.calc('p == 0'))" },
  { name: "tidy", js: () => tidy({ lumilang: 1, id: "x", classes: { ...house.CLASSES }, root: { type: "box", children: [house.ln([[0, 0], [1, 1]], "h_pv"), house.ln([[0, 0], [1, 2]], ["h_ink", "h_s_warn"]), house.ln([[0, 0], [1, 3]], "h_dim"), house.ln([[0, 0], [1, 4]], "h_dim")] } }),
    py: "tidy({'lumilang': 1, 'id': 'x', 'classes': dict(h.CLASSES), 'root': {'type': 'box', 'children': [h.ln([[0, 0], [1, 1]], 'h_pv'), h.ln([[0, 0], [1, 2]], ['h_ink', 'h_s_warn']), h.ln([[0, 0], [1, 3]], 'h_dim'), h.ln([[0, 0], [1, 4]], 'h_dim')]}})" },
];

/** The numbers Python formats and rounds, for fmtG and pyRound: seeded spreads over seven magnitudes, then exact ties. */
export function numberCases() {
  const r = rng(20261001);
  const values = [];
  for (let i = 0; i < 1500; i++) values.push(Number(((r() - 0.5) * 2 * [1000, 100, 10, 1, 0.1, 0.01, 0.001][i % 7]).toPrecision(12)));
  // exact binary ties at the 3rd, 4th and 6th digit, where toPrecision and Python disagree
  values.push(0.125, 0.375, 1.0625, 2.5, 3.5, 1.5, 100.5, 1.00005, 0.00025, 1234.5, 8.3333333, 0.0001, 0.00009999, 123456.5, 99999.95, 9.9995);
  const halves = [];
  for (let k = -40; k <= 400; k++) halves.push(k / 2);
  halves.push(38.5454, 34.5, 2.675, -0.5, -1.5);
  return { values, halves };
}
