// chooseStep, the ledger and the validator against the design's baseline table, the fairness rule and a mutation of every guard.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as choose from "../choose.js";

const here = new URL("../", import.meta.url);
const cases = (name) => JSON.parse(readFileSync(new URL(`vectors/${name}.json`, here), "utf8")).cases;
const byName = (name, prefix) => cases(name).find((c) => c.name.startsWith(prefix));

test("the 7-inch family less the add-on's board scores as its input note says and starts with the diagonal", () => {
  const { out } = byName("choose", "the 7-inch family");
  assert.equal(out.action, "ask_diagonal");
  const row = (id) => out.scores.find((score) => score.id.startsWith(id));
  const table = { photo_or_silkscreen: [0.78, 2, 2], "draw_through_map[disp_a]": [0.59, 29 / 7, 5], ask_diagonal: [0.54, 13 / 7, 2], "touch_trial[touc_a]": [0.27, 37 / 7, 6], ask_resolution: [0.01, 37 / 7, 6] };
  for (const [id, [bits, left, worst]] of Object.entries(table)) {
    assert.equal(row(id).bits.toFixed(2), bits.toFixed(2), id);
    assert.ok(Math.abs(row(id).expected_left - left) < 1e-6, id);
    assert.equal(row(id).worst, worst, id);
  }
  for (const id of ["lamp_trial", "ask_touch", "ask_tech", "ask_card_slot"]) assert.equal(row(id).bits, 0, id);
});

test("a scanned board and an unscanned one with the same declared data give the same view and the same step", () => {
  const [scanned, plain] = cases("ai_view");
  assert.deepEqual(scanned.out.candidates[0], plain.out.candidates[0]);
  assert.deepEqual(scanned.out, plain.out);
  const [withScan, without] = cases("choose").filter((c) => c.name.startsWith("a scanned board and its unscanned twin"));
  assert.deepEqual(withScan.out, without.out);
});

test("library and answer-key facts change nothing in the view or the step", () => {
  const { in: state } = byName("ai_view", "a scanned board");
  const actions = [{ id: "ask_diag", drive: "none", consent: "none", cost_s: 15, reveals: ["diag"] }];
  const bare = structuredClone(state);
  for (const candidate of bare.candidates) candidate.facts = Object.fromEntries(Object.entries(candidate.facts).filter(([, fact]) => fact.source === "declared"));
  assert.deepEqual(choose.aiView(state), choose.aiView(bare));
  assert.deepEqual(choose.chooseStep(state, actions), choose.chooseStep(bare, actions));
  const loud = structuredClone(state);
  loud.candidates[0].facts.diag = { value: 4.3, source: "library" };
  assert.equal(choose.aiView(loud).candidates[0].facts.diag, undefined);
});

test("an exclusion nobody classified stays closed and a defect mark opens it", () => {
  assert.deepEqual(choose.reopenable([{ id: "a", class: "hard" }, { id: "b", class: "soft" }, { id: "b", class: "hard" }, { id: "c", class: "defect" }]), ["c"]);
  assert.deepEqual(choose.reopenable([{ id: "a", class: "hard-by-owner" }, { id: "b", class: "soft" }]), ["b"]);
});

// Every `// guard:` line is switched off in turn; some vector of the file's group must fail.
const GUARD_GROUPS = { fact_source: "ai_view", ledger_source: "ai_view", not_whitelisted: "validate_choice", i2c_write_unselected: "validate_choice", no_consent: "validate_choice", reopen_unknown: "validate_choice", reopen_hard: "validate_choice" };
const RUNNERS = {
  ai_view: (module, c) => module.aiView(c.in),
  validate_choice: (module, c) => module.validateChoice(c.in.choice, c.in.state, c.in.actions, c.in.consent_state),
};

test("switching any guard off fails a vector", async () => {
  const source = readFileSync(new URL("choose.js", here), "utf8");
  const lines = source.split("\n");
  const guards = lines.filter((line) => line.includes("// guard:")).map((line) => line.match(/\/\/ guard:(\w+)/)[1]);
  assert.deepEqual([...guards].sort(), Object.keys(GUARD_GROUPS).sort());
  const directory = mkdtempSync(join(tmpdir(), "choose-mutation-"));
  const rank = pathToFileURL(new URL("rank.js", here).pathname).href;
  for (const guard of guards) {
    const mutated = lines.map((line) => (line.includes(`// guard:${guard}`) ? line.replace("if (", "if (false && ") : line)).join("\n");
    assert.notEqual(mutated, source, guard);
    const file = join(directory, `${guard}.mjs`);
    writeFileSync(file, mutated.replace('"./rank.js"', JSON.stringify(rank)));
    const module = await import(pathToFileURL(file).href);
    const group = GUARD_GROUPS[guard];
    const failed = cases(group).some((c) => { try { assert.deepEqual(JSON.parse(JSON.stringify(RUNNERS[group](module, c))), c.out); return false; } catch { return true; } });
    assert.ok(failed, `no vector fails with ${guard} off`);
  }
});
