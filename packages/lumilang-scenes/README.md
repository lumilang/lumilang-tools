# @lumilang/scenes

Pure generators for LumiLang example documents, and one registry of them. display-fleet's `lumilang/examples/<id>/generate.mjs` calls it, so do the docs and (planned) the MCP server: one source for the committed `*.lumi.json`.

```js
import { GENERATORS, run } from "@lumilang/scenes";
const out = run("energy_house", { beat_ms: 300 }, { seed: 0 });
out.document;   // annotated LumiLang document: plain JSON, `_comment` on every node that has children
out.state;      // the example's canonical reading;  out.cases: further readings by name
```

## Registry

`GENERATORS` is a list of `{ id, title, group, summary, version, params, cost, run(params?, ctx?) }`.

- `params`: `{ name: { type: "integer"|"number"|"boolean"|"enum"|"string", min, max, default, unit?, enum?, maxLength?, description } }`. Every number has both bounds. A value out of range, of the wrong type or unknown is refused with `ParamError` (`code` `param_invalid` or `param_unknown`, `param`, a message naming the value and the range); nothing is clamped. Cross-parameter rules refuse the same way. Every `*_ms` step is at least 150.
- `ctx`: `{ seed: uint32, hour?, date?, weather? }`. All a generator may know of the world; the ported ones draw no noise (`rng(seed)` is there for those that will).
- `cost`: `{ basis: "counted", nodes, boards, animated, min_step_ms }`, nodes of the document with notes dropped.
- `run` returns `{ id, version, params (resolved), document, state, cases }`.

## Contract

- **Pure.** No clock, randomness, file, network, environment or Node built-in; ES2020 only (`test/purity.test.js` reads the sources). The one Node file is `src/node/harness.js`, the `generate.mjs` command line. Output is plain JSON, the same bytes for the same parameters and seed.
- **Notes.** Every node with children carries `_comment` (one line, at most 200 characters), and may carry `_role`. A `_` member is a LumiLang note (FMT-6): the panel parser, lumilangcheck and the host drop it, so the committed example is `dropNotes(document)` laid out by lumilang-format. The golden test holds that byte for byte.
- **Ports.** A port keeps Python's results exactly: `pyRound` (half to even), `fmtG` (`:g` with ties to even), key order, `deepCopy` that keeps sharing. `test/parity-cases.js` is each shared helper beside the Python call it replaces; `test/fixtures/python-parity.json` records the Python answers.

## Adding a generator

Write `src/gen/<id>.js` exporting `id`, `title`, `params`, `check?(params)`, `run(params, ctx)`; register it in `src/registry.js`; add `lumilang/examples/<id>/generate.mjs` in display-fleet; `npm test`, then `node scripts/record-golden.mjs <display-fleet root>`. A port deletes the example's `generate.py` in the same commit, once the output is identical.
