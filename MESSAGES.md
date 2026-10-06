# Writing a warning

The standard for every message a person reads from one of our tools: a lumilangcheck finding, an editor diagnostic, a panel log line someone acts on, a Home Assistant notice, a CI or pre-push refusal. Each tool holds its own messages to it with a test.

## A message says three things

1. **What** is wrong, in the author's terms: the node id or path and the property, the file and line, the entity - the names they wrote, not ours.
2. **Why** it matters on the panel or for the user: the concrete consequence - "is refused", "never shows", "redraws the whole screen on each change", "costs about 640 B of heap".
3. **Fix**: one concrete action, in the imperative - "Give the binding a `min` and a `max`."

## Rules

- **Short.** The main line (what and why; the location printed before it does not count) aims for 15 words or fewer. **25 words is the ceiling.** Going past it needs a recorded exception - an allowlist entry beside the tool's message test naming the code and the reason - and the test refuses any other.
- **The fix is its own part** - a separate field where the tool has fields, else the sentence after the main line - one action, 15 words at most.
- **Plain English.** Full sentences; no function, file, struct or table names from our code; no requirement, issue or section ids in the main line. An id goes in its own field (`ref`), where the tool can show it as a link.
- **Numbers carry units** (B, KB, ms, mm, px, %), rounded to what the reader needs.
- **A stable code per kind of message**: short, lower-case, kebab-case, never reused for another meaning. The text may be reworded; the code may not change.
- **Severity says what happens.** Error: refused, or does not work. Warning: works, but wrong or costly on the panel. Info: a saving or a tidy-up the reader may skip.
- **Say it once, certainly.** No "likely" or "may" unless the outcome depends on something the tool cannot see - then name that thing.
- **One shape per code.** Two findings of the same code differ only in names and numbers.

## Example

Before: `hidden reads 'humid.hour', which a finger writes while it is down: a change rebuilds the screen, so it holds still until release - use a `while` look (opacity, colour) instead`

After: `'hidden' reads 'humid.hour', which a drag changes: the screen holds still until the finger lifts.` Fix: `Show the drag with a \`while\` look (opacity or colour) instead.`

## In lumilangcheck

A finding carries `message` (`<what>: <why>`), `fix` and, where one exists, `ref`; `line()` prints `<where>: <message>. <fix>.` and the language server shows the same text. `packages/lumilangcheck/test_messages.mjs` holds every call that makes a finding, and every finding its fixtures raise, to this page: both parts and a fix, the word limits, no jargon (a C name, a file, an id, a hedge), a kebab-case code. An exception to the 25 words goes in `packages/lumilangcheck/messages-allow.json` as `{rule, starts, reason}`.
