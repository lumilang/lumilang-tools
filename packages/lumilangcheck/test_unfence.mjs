/* A model that is told to reply with the document only often wraps it in a Markdown code fence. A fence is not part of the
 * document: wherever a document enters as text, exactly one wrapping fence is removed and said so (info), the bare document is
 * checked, and --fix and --emit give the bare document. Anything that is not exactly one wrapping fence stays an error that
 * names what is wrong. `node test_unfence.mjs [--mutants]`; the commands are test_unfence_cli.mjs. */
import assert from "node:assert/strict";
import { checkText, documentText, line, unfence } from "./lumilangcheck.js";
import { shapeFaults } from "./messagerules.mjs";
import { runSlips } from "./plantedslips.mjs";

const GOOD = '{"lumilang": 1, "id": "ok", "root": {"type": "label", "text": "hello"}}';
const BAD = '{"lumilang": 1, "id": "t", "root": {"type": "label", "text": "hi", "colour": 1}}';
const UNITS = '{"lumilang": 1, "id": "t", "root": {"type": "box", "width": "20px", "height": 10}}';
const fenced = (doc, open = "```json", close = "```") => `${open}\n${doc}\n${close}\n`;

// --- unfence: what is taken off ----------------------------------------------------------------------

const taken = (text) => {
  const u = unfence(text);
  assert.equal(u.problem, null, `no problem in ${JSON.stringify(text)}`);
  assert.equal(u.removed, true, `a fence is removed from ${JSON.stringify(text)}`);
  return u;
};
assert.equal(taken(fenced(GOOD)).text, `${GOOD}\n`, "a json fence");
assert.equal(taken(fenced(GOOD, "```")).text, `${GOOD}\n`, "a fence with no tag");
assert.equal(taken(fenced(GOOD, "```JSON")).text, `${GOOD}\n`, "the tag in capitals");
assert.equal(taken(`\n\n${fenced(GOOD)}\n\n`).text, `${GOOD}\n`, "blank lines around the fence");
assert.equal(taken(`  \n${fenced(GOOD)}  \n`).text, `${GOOD}\n`, "blank lines with spaces");
assert.equal(taken(fenced(GOOD, "~~~json", "~~~")).text, `${GOOD}\n`, "a tilde fence");
assert.equal(taken(fenced(GOOD, "````json", "`````")).text, `${GOOD}\n`, "a longer closing mark");
assert.equal(taken(`\`\`\`json\r\n${GOOD}\r\n\`\`\`\r\n`).text, `${GOOD}\r\n`, "the line ending is kept");
assert.equal(taken(`\`\`\`json\n{\n  "a": 1\n}\n\`\`\``).text, '{\n  "a": 1\n}\n', "the document's own lines stay as written");
assert.equal(taken(fenced(GOOD)).line, 1);
assert.equal(taken(`\n\n${fenced(GOOD)}`).line, 3, "the line the fence opens on");

// one line of text outside the fence, and nothing else outside it
const before = taken(`Here is the document:\n${fenced(GOOD)}`);
assert.equal(before.text, `${GOOD}\n`);
assert.deepEqual(before.prose, { line: 1, name: "Here is the document:" }, "a line before the fence goes with it");
assert.deepEqual(taken(`${fenced(GOOD)}\nHope this helps.\n`).prose, { line: 5, name: "Hope this helps." }, "and one after");
assert.equal(taken(fenced(GOOD)).prose, null);

// --- unfence: what is not taken off -------------------------------------------------------------------

const refused = (text, want) => {
  const u = unfence(text);
  assert.equal(u.removed, false, `nothing is removed from ${JSON.stringify(text)}`);
  assert.equal(u.text, text, "the text is given back as it was");
  assert.deepEqual(u.problem, want, JSON.stringify(text));
};
const BLOCK = fenced(GOOD);
refused(`${BLOCK}\n${BLOCK}`, { kind: "many", count: 2 });
refused(`${fenced(GOOD, "```json", "```json")}`, { kind: "many", count: 2 });
refused(`${BLOCK}\n${BLOCK}\n${BLOCK}`, { kind: "many", count: 3 });
refused(`\`\`\`json\n${GOOD}\n`, { kind: "open", line: 1 });
refused(fenced(GOOD, "```json", "~~~"), { kind: "open", line: 1 });
refused(fenced(GOOD, "````json", "```"), { kind: "open", line: 1 });
refused(fenced(GOOD, "```xml"), { kind: "tag", line: 1, name: "xml" });
refused(fenced(GOOD, "```javascript"), { kind: "tag", line: 1, name: "javascript" });
refused(`\`\`\`json\n${GOOD}\n\`\`\` Hope this helps`, { kind: "tag", line: 3, name: "Hope this helps" });
refused(`Here is the document:\nIt is a clock.\n${BLOCK}`, { kind: "text", line: 1, name: "Here is the document:" });
refused(`Here:\n${BLOCK}\nHope this helps.\n`, { kind: "text", line: 1, name: "Here:" });
refused(`${BLOCK}\nHope this helps.\nBye.`, { kind: "text", line: 5, name: "Hope this helps." });
refused(`${GOOD}\n${BLOCK}`, { kind: "text", line: 1, name: GOOD.slice(0, 39) + "\u2026" });
// text beside a bare document
refused(`Here is the document:\n${GOOD}\n`, { kind: "text", line: 1, name: "Here is the document:" });
refused(`${GOOD}\nI hope this helps.\n`, { kind: "text", line: 2, name: "I hope this helps." });
refused(`Here it is:\n{\n  "lumilang": 1,\n  "id": "t",\n  "root": {"type": "label", "text": "x"}\n}\nDone.`, { kind: "text", line: 1, name: "Here it is:" });
refused(`It's \`the\` document:\n${GOOD}`, { kind: "text", line: 1, name: "It\u2019s \u2019the\u2019 document:" });
refused(`${"a long line of words ".repeat(5)}\n${GOOD}`, { kind: "text", line: 1, name: "a long line of words a long line of wor\u2026" });

// bad JSON with no fence and nothing beside it is left to JSON.parse, however its nested objects are laid out
const broken = '{\n  "lumilang": 1,\n  "id": "t",\n  "root": {\n    "type": "col",\n    "children": [\n      {\n        "type": "label"\n      },\n      {\n        "type": "label"\n      }\n    ]\n  },\n}\n';
assert.deepEqual(unfence(broken), { text: broken, removed: false, line: 0, prose: null, problem: null }, "a trailing comma is not text beside the document");
assert.throws(() => checkText(broken), SyntaxError);
assert.deepEqual(unfence(fenced(broken)).problem, null, "nor under a fence");
assert.throws(() => checkText(fenced(broken)), SyntaxError);

// a document that is already bare is given back untouched, and what looks like a fence inside a string is data
for (const bare of [GOOD, `${GOOD}\n`, `\n  ${GOOD}\n\n`, '{"lumilang": 1, "text": "```json\\n{}\\n```"}', '{\n  "text": "```json",\n  "more": "~~~"\n}\n', "[1, 2]", "not json at all", ""]) {
  assert.deepEqual(unfence(bare), { text: bare, removed: false, line: 0, prose: null, problem: null }, JSON.stringify(bare));
}
const inString = JSON.stringify({ lumilang: 1, id: "t", root: { type: "label", text: "```json\n[]\n```" } });
assert.equal(unfence(inString).removed, false, "a fence written inside a string value stays");
assert.equal(unfence(`${inString}\n`).text, `${inString}\n`);
assert.equal(checkText(inString).some((f) => f.rule === "code-fence"), false, "and is not noted");
assert.equal(checkText(inString).filter((f) => f.severity === "error").length, 0, "nor refused");
const inFenced = fenced(inString);
assert.equal(unfence(inFenced).text, `${inString}\n`, "a fence round a document that holds one in a string takes off the outer one only");
assert.equal(JSON.parse(unfence(inFenced).text).root.text, "```json\n[]\n```");
assert.equal(unfence(null).removed, false, "not text: given back");

// --- checkText: the bare document is checked ------------------------------------------------------------

const without = (findings) => findings.filter((f) => f.rule !== "code-fence" && f.rule !== "fence-text");
for (const [name, doc] of [["accepted", GOOD], ["refused", BAD], ["with a safe fix", UNITS]]) {
  const bare = checkText(doc);
  const wrapped = checkText(fenced(doc));
  assert.deepEqual(without(wrapped), bare, `a fenced document that is ${name} is checked as the bare one is`);
  assert.equal(wrapped.length, bare.length + 1);
  const [note] = wrapped;
  assert.equal(note.severity, "info", "the fence is a note, not a refusal");
  assert.equal(note.rule, "code-fence");
  assert.equal(note.where, "line 1");
  assert.equal(note.message, "the document is wrapped in a code fence: a document is bare JSON, so the fence around it was removed");
  assert.equal(note.fix, "Reply with the document only, without a code fence");
  assert.equal(bare.some((f) => f.rule === "code-fence"), false, "a bare document has no note");
}
assert.equal(checkText(GOOD).length, 0, "a bare document that is accepted says nothing");
assert.equal(checkText(fenced(GOOD)).filter((f) => f.severity !== "info").length, 0, "a fenced one is accepted");
assert.equal(checkText(fenced(BAD)).filter((f) => f.severity === "error").length, 1, "a real finding under the fence is still found");
assert.equal(checkText(fenced(BAD))[1].path, "root/colour");
assert.equal(checkText(fenced(GOOD, "```")).some((f) => f.rule === "code-fence"), true, "an untagged fence is noted too");
assert.equal(checkText(`\n\n${fenced(GOOD)}\n\n`)[0].where, "line 3", "the note names the line the fence opened on");

const prose = checkText(`Here is the document:\n${fenced(GOOD)}`);
assert.deepEqual(prose.map((f) => `${f.severity} ${f.rule} ${f.where}`), ["info code-fence line 2", "info fence-text line 1"], "a line beside the fence is noted too");
assert.equal(prose[1].message, "'Here is the document:' stands outside the code fence: a document is bare JSON, so that line was removed with the fence");

const twice = checkText(fenced('{"lumilang": 1, "id": "t", "root": {"type": "label", "text": "a", "text": "b"}}'));
assert.deepEqual(twice.map((f) => f.rule), ["code-fence", "duplicate-key"], "a member said twice under the fence is still refused");
assert.throws(() => checkText(GOOD, { stateText: fenced("{}") }), SyntaxError, "a state is not a document: a fence round it is not taken off");
assert.deepEqual(without(checkText(fenced(GOOD), { stateText: '{"a": 1}' })), checkText(GOOD, { stateText: '{"a": 1}' }), "a state beside a fenced document");

// --- checkText: what is refused names what is wrong ------------------------------------------------------

const named = (text) => {
  const found = checkText(text);
  assert.equal(found.length, 1, JSON.stringify(found));
  assert.equal(found[0].severity, "error");
  return found[0];
};
const text = named(`Here is the document:\n${GOOD}`);
assert.equal(text.rule, "document-text");
assert.equal(text.where, "line 1");
assert.equal(text.message, "'Here is the document:' stands outside the document: a document is bare JSON, so the text cannot be read as one");
assert.equal(text.fix, "Send the document only, with no text around it");
assert.equal(named(`${GOOD}\nHope this helps.`).message.split(":")[0], "'Hope this helps.' stands outside the document", "text after the document");
assert.equal(named(`Here:\nMore:\n${fenced(GOOD)}`).rule, "document-text", "two lines beside a fence");
const two = named(`${fenced(GOOD)}\n${fenced(BAD)}`);
assert.equal(two.rule, "code-fence-many");
assert.equal(two.message, "the text holds 2 code fences: which one is the document is unclear, so nothing was checked");
const open = named(`\`\`\`json\n${GOOD}\n`);
assert.equal(open.rule, "code-fence-open");
assert.equal(open.message, "the code fence is never closed: where the document ends is unclear, so nothing was checked");
const tag = named(fenced(GOOD, "```xml"));
assert.equal(tag.rule, "code-fence-tag");
assert.equal(tag.message, "the code fence is marked 'xml': only a json fence is taken off, so nothing was checked");
assert.equal(tag.fix, "Send the document as bare JSON");
assert.throws(() => checkText("not json at all"), SyntaxError, "text with no document in it still fails as before");
assert.throws(() => checkText("Here is the document: {oops}"), SyntaxError, "so does broken JSON");
assert.throws(() => checkText(fenced("{oops}")), SyntaxError, "and broken JSON under a fence");

// every message holds to MESSAGES.md
const everything = [
  ...checkText(fenced(GOOD)), ...checkText(`Here is the document:\n${fenced(GOOD)}`), text, two, open, tag,
  ...checkText(`${GOOD}\nBye.`),
];
for (const f of everything) assert.deepEqual(shapeFaults(f), [], `${f.rule}: ${line(f)}`);
assert.deepEqual(documentText(GOOD), { text: GOOD, findings: [] });

console.log("test_unfence: ok");

if (process.argv.includes("--mutants")) {
  await runSlips("test_unfence.mjs", [
    ["unfence.js", "if (open.rest && !/^json$/i.test(open.rest)) return", "if (false) return", "any language tag is taken off"],
    ["unfence.js", "if (marks.length > 2) return", "if (marks.length > 99) return", "a second fence is taken as text"],
    ["unfence.js", "if (outside.length > 1 || (", "if ((", "any number of lines beside the fence go"],
    ["unfence.js", "outside.length === 1 && OPENS.test(outside[0].l)", "false", "a document beside the fence goes as a line of text"],
    ["unfence.js", "if (close.mark[0] !== open.mark[0] || close.mark.length < open.mark.length) return refuse", "if (false) return refuse", "any closing mark closes"],
    ["unfence.js", "if (!close) return refuse", "if (!close) return same;\n  if (false) return refuse", "a fence never closed is taken off"],
    ["unfence.js", "return at < 0 ? null : { kind: \"text\"", "return at < 0 || true ? null : { kind: \"text\"", "text beside a bare document is not named"],
    ["unfence.js", "const eol = text.includes(\"\\r\\n\") ? \"\\r\\n\" : \"\\n\";", "const eol = \"\\n\";", "the line ending changes"],
    ["unfence.js", "removed: true, line: open.at + 1, prose", "removed: false, line: open.at + 1, prose", "a fence is taken off and not said"],
    ["lumilangcheck.js", "info(\"code-fence\"", "warn(\"code-fence\"", "the note is a warning"],
    ["lumilangcheck.js", "return [...read.findings, ...check(JSON.parse(read.text)", "return [...check(JSON.parse(read.text)", "the note is not reported"],
    ["lumilangcheck.js", "check(JSON.parse(read.text), stateText", "check(JSON.parse(text), stateText", "the fenced text is parsed"],
    ["lumilangcheck.js", "if (read.findings.some((f) => f.severity === \"error\")) return read.findings;", "", "a refused text is parsed anyway"],
  ]);
}
