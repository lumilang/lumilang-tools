// repair.js beyond the vectors: what no candidate may ever contain, over every corpus board and every symptom the table knows. @req SRV-36 @req SRV-38
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NEVER_TARGET, REPAIR_CLASSES, peersOf, repairCandidates, touchControllerOrder } from "../repair.js";

const boards = JSON.parse(readFileSync(new URL("../vectors/inputs/repair.json", import.meta.url), "utf8")).corpus.boards;
const corpus = { boards };
const symptoms = REPAIR_CLASSES.flatMap((repairClass) => repairClass.symptoms).map((symptom) => ({ kind: symptom.kind, value: symptom.value ?? symptom.min ?? true, origin: "user" }));
const everyPin = Array.from({ length: 49 }, (_, pin) => `${pin}=F10`).join(" ");
const sized = boards.filter((board) => board.mcu && board.panel?.width);

test("no candidate targets flash, console, native USB or a claimed display pin, and each differs from the board and has peers", () => {
  let total = 0;
  for (const board of sized) {
    const record = { v: 2, src: "probe", fw: "x", chip: board.mcu, pins: everyPin, con: { u0: false, usj: true } };
    for (const candidate of repairCandidates(record, board, symptoms, corpus)) {
      total++;
      const forbidden = [...(NEVER_TARGET.flash[board.mcu] ?? []), ...(NEVER_TARGET.console[board.mcu] ?? [])];
      assert.deepEqual(candidate.pins.filter((pin) => forbidden.includes(pin)), [], board.id);
      assert.ok(candidate.peers.length > 0 && !candidate.peers.includes(board.id), board.id);
      assert.ok(candidate.drives.every((pin) => candidate.pins.includes(pin)), board.id);
      assert.notDeepEqual(candidate.change.from, candidate.change.to, board.id);
      if (candidate.class === "touch") assert.deepEqual(candidate.pins.filter((pin) => [board.pins.backlight, board.pins.pclk, board.pins.de, ...(board.pins.data ?? [])].includes(pin)), [], board.id);
      if (board.mcu === "ESP32-S3") assert.deepEqual(candidate.pins.filter((pin) => pin === 19 || pin === 20), [], `${board.id}: native USB`);
    }
  }
  assert.ok(total > 20, `only ${total} candidates were exercised`);
});

test("every peer shares the display and the chip, and the order is by peer count", () => {
  for (const board of sized) {
    for (const peer of peersOf(board, corpus, board.mcu)) {
      assert.equal(peer.panel.bus, board.panel.bus);
      assert.equal(peer.mcu, board.mcu);
      assert.notEqual(peer.id, board.id);
    }
    const order = touchControllerOrder(board, corpus);
    assert.deepEqual(order.map((entry) => entry.peers.length), order.map((entry) => entry.peers.length).sort((left, right) => right - left), board.id);
  }
});

test("a board with no peers, and a call with no symptoms, give an empty list", () => {
  const lonely = { id: "lonely", mcu: "ESP32-S3", panel: { bus: "rgb", controller: "XX0000", width: 10, height: 10 } };
  assert.deepEqual(repairCandidates({ chip: "ESP32-S3" }, lonely, symptoms, corpus), []);
  assert.deepEqual(touchControllerOrder(lonely, corpus), []);
  assert.deepEqual(repairCandidates({ chip: "ESP32-S3" }, sized[0], [], corpus), []);
  assert.deepEqual(repairCandidates(null, null, symptoms, corpus), []);
});
