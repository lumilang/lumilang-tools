# @lumilang/check

Refuses a LumiLang document the panel would refuse or draw wrong, before it is sent.

```sh
lumilangcheck doc.lumi.json [--manifest device.json] [--state state.json] [--lib dir]... [--icons index.json] [--still]   # exit 0 accepted, 1 refused, 2 usage
lumilanginterface doc.lumi.json [state.json] [--sidecar] | lumilanginterface --survey doc...   # the state keys to bind to Home Assistant, or a draft sidecar (WEB-71, WEB-72)
lumilanglib resolve doc.lumi.json --lib dir... [--lock]      # the document with its `use` inlined, or its lock (FMT-5)
lumilanglib build lib-dir [--out dir] | lumilanglib check lib-dir [--lib dir]... [--against published.lib.json]
lumilanglib fetch doc.lumi.json --cache dir [--store host]    # each `store:<item>@<seq>#<sha256>` fetched, checked, cached; then --lib dir (FMT-13)
```

```js
import { check, line } from "@lumilang/check";
for (const f of check(doc, { manifest, state })) console.log(f.severity, f.rule, line(f));
```

`check()` returns findings: `severity` (error, warning, info), `rule` (a stable code), `message` (`<what>: <why>`), `fix` (one action), `ref` (the requirement or issue, when there is one), and where it is - `path` and `property`, `token` inside an `expr`, or `style` / `state`. Messages follow [MESSAGES.md](../../MESSAGES.md); `node test_messages.mjs` holds them to it and `node test_accuracy.mjs` holds the warnings that were once wrong about the panel.

- `written-words.json` the words an author writes that LumiLang spells another way (`flex`, `margin`, `20px`, `onClick`, `gray`, `h2`, `hover` ...) and what to write instead, by place: a key, an `on` event, a document key, a node type, a size, a colour, a font, a look state, or the value of one key. `./lumilangwords` consults it before any spelling guess (a guess is made only within one edit of a short word, two of a long one), so a refusal says where a key lives or what to write; `test_words.mjs` holds each entry to the format and to MESSAGES.md and plants a slip per gate.
- A refusal that has a mechanical fix carries `fix_ops`, doc_patch's operations (RFC 6902: add, replace, remove, move) to send unchanged, and `fix_safe`: true when the change cannot alter what the author meant (a kebab-case key in snake_case, `20px` as `20`, `text` as `label`); `./fixops` applies them (`applyOperations`). `groupUnknownNames(findings)` folds the unknown keys of one node into one refusal with every name and its replacement; check() itself marks each key.
- `./lumiexpr` the expression grammar and which names an expression may read where; `./lumilangwalk` the document walk; `./lumilangnames` the words grouped by role; `./schemacheck` schema lookups (`describe`, `propertiesAt`).
- `./lumilanglib` component libraries (`resolve`, `visible`), browser-safe; `./libload` reads them off a disk (`loadLibs`, `libsNear`); `./libcheck` holds a library to its importers (`checkLibrary`, `compat`, `contract`). `node test_lumilanglib.mjs` tests them on `fixtures/`. `./storefetch` (node only) is the toolchain's one network step: a store reference fetched from an allow-listed https store, checked against its pin and cached as a library (`node test_storefetch.mjs`).
- `./data` the parsed schema, motion, route and globals models; `./lumilang.schema.json`, `./names.json`, `./motion.json`, `./route.json`, `./globals.json` the files.
- `./globals.json` the globals a panel provides, the published firmware/document contract (UI-89): `checkGlobals` holds a document's `globals` to it; bump `version` and add a `changelog` entry on any change. `./contract.schema.json` is the shape of such a contract file (keys, groups, versioning), for any firmware/document contract.
- A document's top-level `shared` lists up to four state keys that more than one party writes (PRO-7); `checkShared` refuses a global or a repeat and notes a key nothing uses. Additive within `"lumilang": 1`.
- `checkSetLimits` refuses a `set` past `SET_KEYS_MAX` (16) keys, `checkSystemVerbs` an app that emits `home`, `exit` or `quit`, `checkSetReads` a `set` expression naming a key the state lacks, and `checkMotion` a motion kind one or two letters from a real one; `node test_checker_holes.mjs --mutants` plants a slip per gate. A `repeat` count is `REPEAT_COUNT_MAX` (255).
- `checkReaction` refuses an action on a watcher (rule `reaction`, display-fleet FMT-16): only an input runs one. `TRIGGERS` classes every `on` key; `node test_reaction.mjs` holds it to the schema.
- `checkTouch` warns of a tap target whose own `width` or `height` is under 7 mm (`touch-size`) and of tap targets a stated `gap` puts under 2 mm apart (`touch-gap`), TOUCH.md 1 and 3, from `./touch.json`, the one place the floors live: `lumilang-mcp` and `lumilang/uicheck.py` name the same numbers. A bare number counts only where the manifest gives a dpi. A `note`, a slider or arc track, a node with `hit`, a bound `hidden`, `space_between`, a grid and any size a patch or conditional class may set are left alone. Left to the renderer (render, `uicheck`): percent and `fill` sizes, text-driven `hug`, default gaps, overlap through a scroll, glass shapes, targets inside a drag. `node test_touch.mjs [--mutants]`.
- `checkKindKeys` refuses a key the node's kind never reads, on the node or in its size-class patch, and warns of one in a class no node naming it reads it from (rules `kind-key`, `patch-key`, display-fleet FMT-24), from `./kind-keys.json`, measured off the renderer; `checkDeadValues` flags a value its kind reads and does nothing with. `node test_kind_keys.mjs`.
- `checkRepeatRuns` notes siblings that differ only by a constant step in `at`, `width`, `height` or `rotate` (never `points`, where `i` is the point index) with the heap a `repeat` would save, fitted to render.wasm (display-fleet UI-51); `node test_repeat_runs.mjs`.
- `checkCache` warns when a cached surface (`cache`, display-fleet UI-94) holds a scrolling container, whose every step stales the copy; `node test_cache.mjs`.
- `checkRepeat` takes a repeat nested one level in a `shapes` group, its outer index named by `as`, refuses a third level, a missing `as`, an outer `binding`, an `ease` under it and a group past 255 repeat entries (F113), and notes that flat repeats are cheaper per state change (display-fleet UI-59); `node test_nested_repeat.mjs`.
- `./theme-contract.json` the theme tokens the panel's firmware provides (display-fleet #1440): the schema's colour and font enums are its names; `./themecontract` checks a contract (`contractProblems`) and swaps another firmware's names in (`schemaFor`, `check(doc, { themeContract })`, `--theme-contract`); `./theme-contract.schema.json` its shape, contract.schema.json's envelope with `tokens` for `keys`. Bump `version` and add a `changelog` entry on any change.
