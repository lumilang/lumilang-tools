/* The rules MESSAGES.md sets a finding's wording, as code: test_messages.mjs holds the checker to them, test_words.mjs the words table. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

export const MAIN_WORDS = 25, FIX_WORDS = 15;
/* A main line past MAIN_WORDS needs an entry here: the code, the start of the message, and why it cannot be shorter. */
const LONG = JSON.parse(readFileSync(join(HERE, "messages-allow.json"), "utf8")).long;

/** The words a reader reads: a quoted name, a path or a number is one word. */
export const words = (s) => s.replace(/`[^`]*`|'[^']*'|"[^"]*"/g, "X").split(/\s+/).filter((w) => /[A-Za-z0-9]/.test(w)).length;

/* Internal jargon a message must not carry, checked on the text with quoted names (the author's own) masked. */
export const JARGON = [
  [/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/, "a C constant"],
  [/\b\w+\(\)/, "a function name"],
  [/\b(lv_\w+|luminode\w*|lumiexpr_\w+|cost_walk|lumilang_\w+)\b/, "an internal name"],
  [/\b[A-Z]{2,5}-\d+\b/, "a requirement id (put it in `ref`)"],
  [/(^|\s)#\d+\b/, "an issue number (put it in `ref`)"],
  [/\b\w+\.(c|h|inc|py|json|mjs|js|md|yml)\b/, "a file name"],
  [/\b(LVGL|heap|patch table|fast-patch|callgrind|wasm|Ir)\b/, "renderer jargon"],
  [/\bF\d{3}\b/, "a panel error code"],
  [/\b(likely|probably)\b/, "a hedge"],
];
const masked = (s) => s.replace(/`[^`]*`|'[^']*'|"[^"]*"/g, "X");

/** What is wrong with one finding's wording, as a list. */
export function shapeFaults(f) {
  const out = [];
  if (!/^[a-z][a-z0-9-]*$/.test(f.rule)) out.push(`code '${f.rule}' is not a stable kebab-case code`);
  if (typeof f.message !== "string" || !f.message.includes(": ")) out.push("message is not '<what>: <why>'");
  if (typeof f.fix !== "string" || !f.fix.trim()) out.push("no fix");
  if (f.ref !== undefined && !/^([A-Z]+-\d+|#\d+|TOUCH\.md \d+)$/.test(f.ref)) out.push(`ref '${f.ref}' is not a requirement id or an issue`);
  const long = LONG.find((l) => l.rule === f.rule && f.message?.startsWith(l.starts));
  if (typeof f.message === "string" && words(f.message) > MAIN_WORDS && !long) out.push(`main line is ${words(f.message)} words, past ${MAIN_WORDS}`);
  if (typeof f.fix === "string" && words(f.fix) > FIX_WORDS) out.push(`fix is ${words(f.fix)} words, past ${FIX_WORDS}`);
  if (typeof f.fix === "string" && !/^[A-Z]/.test(f.fix)) out.push("fix does not start with a capital, as an imperative does");
  for (const text of [f.message, f.fix].filter((t) => typeof t === "string")) {
    if (/[.;]$/.test(text.trim())) out.push(`'${text.slice(-20)}' ends with punctuation the printer adds`);
    const plain = masked(text);
    for (const [re, what] of JARGON) if (re.test(plain)) out.push(`carries ${what}: ${plain.match(re)[0]}`);
  }
  return out;
}
