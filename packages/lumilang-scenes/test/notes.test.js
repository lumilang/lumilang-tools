import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_NOTE, NoteError, ROLES, checkNotes, countNodes, note } from "../src/notes.js";

test("note puts the comment (and role) on the node and returns it", () => {
  const n = note({ type: "box", width: 1 }, "A box.", "layout");
  assert.equal(n._comment, "A box.");
  assert.equal(n._role, "layout");
  assert.equal(n.width, 1);
  assert.equal(Object.keys(n)[0], "_comment");
});

test("a note is a non-empty one-line string of at most 200 characters, and a role is one of the known roles", () => {
  assert.throws(() => note({}, ""), NoteError);
  assert.throws(() => note({}, " pad"), NoteError);
  assert.throws(() => note({}, "two\nlines"), /one line/);
  assert.throws(() => note({}, "x".repeat(MAX_NOTE + 1)), /201 characters; the limit is 200/);
  assert.throws(() => note({}, /** @type {any} */ (5)), /is number; a note is a string/);
  assert.throws(() => note({}, "ok", "wizard"), /the roles are/);
  assert.doesNotThrow(() => note({}, "x".repeat(MAX_NOTE), ROLES[0]));
});

test("checkNotes finds a container with no comment, a bad comment, a bad role and a stray note key", () => {
  assert.deepEqual(checkNotes({ type: "box", _comment: "ok", children: [{ type: "label", text: "leaf" }] }), []);
  assert.match(checkNotes({ type: "box", children: [{ type: "label" }] }).join(), /note_missing: a box with children/);
  assert.match(checkNotes({ type: "label", _comment: 4 }).join(), /note_invalid/);
  assert.match(checkNotes({ type: "label", _comment: "a\nb" }).join(), /one line/);
  assert.match(checkNotes({ type: "label", _comment: "ok", _role: "wizard" }).join(), /the roles are/);
  assert.match(checkNotes({ type: "label", _doc: "x" }).join(), /unknown note '_doc'/);
  assert.match(checkNotes({ a: [{ type: "row", children: [{}] }] }).join(), /\/a\/0: note_missing/);
});

test("countNodes counts objects with a type and ignores notes", () => {
  assert.equal(countNodes({ root: { type: "box", _comment: "x", children: [{ type: "label" }, [{ type: "line" }], { points: [[0, 1]] }] } }), 3);
});
