# @lumilang/board-fingerprint

**Experimental.** Board detection needs data to work: with a handful of scanned boards in the library it calls most
boards new. This package holds the board fingerprint record (v4 from the probe; v3 and v2 as the panel and older firmware send it) and its matcher, the setup questions, the board
library, the identify-step texts, the setup-record and contribution builders and the promotion rule. The flashing page, Home Assistant and the fleet API use it. There are two
implementations, `index.js` (ESM, no dependencies, no DOM, nothing Node-specific; types built by `tsc` from JSDoc)
and `python/board_fingerprint.py` (standard library only). Both give exactly the outputs in `vectors/*.json`. The
contract is display-fleet's `probe/FINGERPRINT.md` (HW-34, HW-35, HW-36, HW-38, WEB-25, WEB-26, SRV-28, HA-54).

The matcher's complete technical specification (inputs, constants, algorithms, chooser, API consumers, conformance map) is [SPEC.md](SPEC.md).

```js
import { parseRecord, loadLibrary, match, chooseQuestion, buildSetupPayload, normaliseLabel, suggestLabels,
  IDENTIFY_LINK_TEXT, promote } from "@lumilang/board-fingerprint";
import libraryJson from "@lumilang/board-fingerprint/library.json" with { type: "json" };

const { library } = loadLibrary(libraryJson);
const { ok, record } = parseRecord(line);                 // a console line, JSON text or object
const r = match(record, library, { answers: { shape: "round" }, can: ["decay", "i2c"] });
// r.decision: match | ambiguous | new | insufficient; r.p_new; r.candidates [{board, L, p, e, terms, d, variant, ...}];
// r.next: pins | decay | i2c | questions | null; r.question: {id, text, answers: [..., "dont_know"]} | null
const body = buildSetupPayload({ client: { kind: "page", version }, record: raw, result: r, outcome, timing });
```

```python
import board_fingerprint as bf
lib = bf.load_library(json.load(open("library.json")))["library"]
r = bf.match(bf.parse_record(line)["record"], lib, answers={"shape": "round"})
```

- The record (`pins` and `decay.pins` are compact strings, so a record fits on one console line): `validateRecord` lists
  every problem as `field:code`. Versions 2, 3 and 4 are read; any other is `v:version`. `parseRecord` also accepts a line
  with a log prefix. A `decay` object holds the sweep's settings and, per pin, the raw values (pulled cycles, floating
  crossing times, edges, spread, idle level, `-1`/`-2` codes), with `cpu_mhz` and `temp_dc` beside it; the written
  classes must be the ones the values give (`decayClasses`, as the probe computes them), else `decay.pins:class`.
  `parseDecayPins` returns the raw values per pin and `heldDirection` the direction its codes show. The normalised
  record carries `decay` (the classes derived from the raw values, `m` read as `n`, which the matcher compares) and
  `decay_raw`. The probe writes v4: `decay.pins` holds only what crossed, each field after its letter, and no class or
  code; `decayEligible(record)` is the one rule for which pins a sweep took, so one it names that `decay.pins` leaves
  out did not cross, and `decayClass(record)` derives the classes from that. `race` (FINGERPRINT.md §1.6) holds pins and
  tallies only, never a time: `pins`, `n` repeats and, per direction, each distinct outcome `[repeats, [rank 1 pins],
  ...]`, a pin that did not flip unlisted; it is checked, stored and carried whole (`inventoryFromRecord`), and nothing
  ranks or matches on it yet. `buildScan`, `checkScan` and `deriveDecay` keep and re-derive from the raw per-trial times
  (`schema/scan.v1.schema.json`); a library sample may carry that scan beside its record, and `library.json` leaves it out.
- The matcher (0.5) weighs each attribute by its likelihood ratio: `evidence(x, sample)` is log2 P(x | that board) /
  P(x | a board not in the library) per attribute (pins, mV, decay, I2C with a GT911's 0x14 read as 0x5D, USB bridge, strap), in integer centibits, so
  both languages add the same integers. A board's `L` is its prior (units in the library; an unseen board's prior is
  the Good-Turing missing mass) plus the evidence of its best sample plus `answerEvidence` of each answer. `match` when
  the best board beats an unseen board by `T_MATCH` and the next board by `T_MARGIN`; `new` when it does not beat an
  unseen board. Only pins measured on both sides count. A pin classed A on one side and F on the other is one class (F) when both
  read within `A_F_BAND_MV` (50, or the pin's own `spread` if larger) of the probe's `A_F_LINE_MV` (2900) with no analog pull-down reading:
  a class set by noise is no difference, but it needs both millivolts, so a v2 sample (none on a free pin) never folds. Decay only separates: each differing float class (the fall and rise letters; never the
  pull letter, which on a v2 sweep timed `gpio_config()`) costs the board `decay.diff` centibits up to `decay.cap`, half of it
  (`decay.diff_mixed`) when the two records' `decay.method` differ (a record without one is the old sweep), an agreeing class
  adds nothing (two different boards can agree), a declined pin is not compared, and decay on one side only is neutral. A sample without an I2C scan takes the i2c term of its board's best scanned sample. Flash and PSRAM never enter it: they give `variant` (same,
  other or unknown). `distance()` still gives `d`, `unit: seen` and the promotion clusters.
- The weights are `MODEL`, generated by `python3 python/estimate_model.py` from `model/priors.json` (every hand-held
  number with its basis), `model/corpus-pins.json` (generated by `npm run generate` from display-fleet's `boards/reference`) and the library's bench and proven
  samples; `--setups <export>` re-estimates answer reliability from proven setups only. Rates move off their
  estimates only past `min_data` in priors.json. `--check` fails when model.json or the embedded blocks are stale.
- Questions are chosen by the mutual information between the board and a fallible answer (each question's `rho` and
  `pdk` in the model), at most three, each with `dont_know`.
- Using the identify service records the session (a setup record); picking a board from the list sends nothing.
  `IDENTIFY_LINK_TEXT` is the one line beside "Identify my board"; `TOS_SENTENCE` the terms' usage sentence.
- A record is additive within its version: fields are only added, all optional. `parseRecord` reads v3 and v2 and
  ignores a field it does not know, listing it in `warnings`; `knownRecord` is what is stored and sent on. v3 carries
  full millivolts and an `adc` block, and its pulled cycles time a register flip; a v3 pin's `mvu`/`mvd` are its
  millivolts in hundreds, so the matcher compares both versions alike. `externalPullOhms` is the firmware's
  resistance formula, held with it to `vectors/external_pull.json`.
- `buildContribution` checks the optional contribution (maker, model, shop link, photo type and size) and requires
  the `CONTRIBUTION_LICENCE_VERSION` tick box (text under CC0 1.0; the photo only verifies and is deleted). `confirmationWeight` and `promote` score soft confirmations and say
  which fingerprint → board clusters may enter the library (`PROMOTE`: QR 1.0, digits 0.5, skipped 0.25, failed
  -1.0; >= 3.0 from >= 3 sessions on >= 2 days with a QR scan, or one QR scan plus a maintainer's approval).
- `buildSetupPayload` is an allowlist. Wi-Fi, NVS, MAC, IP, host names and the like are never copied. An imported
  board configuration keeps its shape but loses secret-like keys (`secretKey`). Labels pass `normaliseLabel`.
- `library.json` is generated (git-ignored) by `python3 python/build_library.py` from `library/samples/*.json` (one sample per file,
  `prov.origin` either `bench` or `confirmed`, `unit` an opaque label, never a MAC) and `library/catalogue.json`.
  `--bundle <display-fleet>/boards/board-data.json` rebuilds the catalogue from the board data bundle, one row per record (needs PyYAML). `--promoted <export>` adds the fleet API's
  promoted clusters after re-checking the rule (at most 20 per board per build). `--check` fails when `library.json` is
  stale, and with `--bundle` when the committed catalogue is not what the bundle builds (`scripts/generate-board-data.sh --pinned` runs both against the display-fleet commit `upstream.json` pins). The catalogue stays committed because the model embedded in `index.js` is estimated from it.
- `vectors/*.json` are generated (git-ignored), written by `python3 python/make_vectors.py` from `vectors/inputs/` (hand-written cases and
  synthetic scans from display-fleet's `probe/test/fingerprint_sim.py`) and the bench library. `npm test` runs both
  implementations against them.
- `fixtures/golden/*.console` are the golden records (HW-34): display-fleet's `make -C probe/test/host golden-write` writes one per
  board profile from the probe's host build (simulated pads, not a board's values), beside a recorded DEV run
  (`dev-35984978-esp32-classic`). `test/golden.test.js` reads each losslessly into `inventoryFromRecord`, and
  `vectors/rank_inventory.json` holds the Python twin to the same inventories.

## Touch judge (`@lumilang/board-fingerprint/touch`, `python/board_touch.py`)

`judgeTouch(record, context)` (`touch-judge/1`, SRV-74, SRV-75) turns a probe's or panel's touch/1 record (the marks drawn and one
tuple per tap: shown, down, up, raw and mapped position, pressure, mark) into `{verdict: pass|fail|unclear, marks, reasons, flags,
features, judge}`; the record's own hit bit and any outcome are never read. A record carrying `absent: {scan: "clean", pins}` (the probe's clean scan of the touch pins) is `absent`, which neither fails nor blocks; a bare claim, taps beside it or no scan evidence is `unclear`. A mark is `hit` inside the target box grown by
max(12 px, target/4), `near` in its quadrant only, else `miss`; a miss pattern one swap or mirror explains is a fail with
`transform:mirror_x` and the like. Flags (`replayed_nonce`, `clock_regress`, `clock_mismatch`, `too_fast`, `duplicate_point`,
`zero_variance`, `shape`) leave the set unclear, as do a legacy line, an unknown version and near marks only. `context` carries what
only the server knows: the step's `nonce`, `nonce_used`, `elapsed_ms`, the page's `rx` stamps, the `marks` drawn and `stopped`. The
thresholds are `LIMITS`, starting values. Both implementations give exactly `vectors/touch_judge.json`; the Python twin's
`# guard:` lines are each held by a vector. `confirmationWeight` takes `touch_required`, `touch` and `touch_denied`.

## Setup sessions (`@lumilang/board-fingerprint/setup`, `python/board_setup.py`)

What an attempt saw and what to try next (display-fleet `research/setup-sessions-2026-10/DESIGN.md`, SRV-35, SRV-36, HW-75).
Both implementations give exactly `vectors/{setup_line,compose_line,line_roles,observations,setup_rules,touch_evidence,touch_fit}.json`.

```js
import { parseLine, normaliseLine, checkObservations, nextLine, checkEvidence, fitTouch, evidenceObservations }
  from "@lumilang/board-fingerprint/setup";
nextLine("id=x bus=spi invert=0", [{ kind: "colour.inverted", value: true, origin: "user" }]);
// {ok, line: "id=x bus=spi invert=1", rules: ["invert"], flip: ["invert"], blocked: [], unruled: []}
```

- **The line.** `setup_fields.json` is the schema of every key (HW-149): kind, length or words, unit, absent default, the panel's `panel_config_t` member, NVS keys, confirm class, capability and need per bus. `SETUP_FIELDS` is its rows by key, in the panel's table order. `parseLine(line, pins?)` refuses an unknown, repeated or
  ill-typed key, `mac`/`ssid`/`pass` and secret-like keys, and with a record's parsed pins a GPIO the chip lacks
  (`pin_absent`) or one the record marks `R` (`pin_reserved`), except the pins of `sdio` and `colink`, a coprocessor's own lines; the third number of `knob` is no GPIO. `tsck` and `tmosi`, a touch chip's own SPI bus (HW-40), are refused in a line with `id` unless `tmiso` and `tcs` are stated too. `normaliseLine` orders the fields as the table does, one
  space apart: a configuration's content address is the sha256 of that string.
- **The composer.** `composeLine(fields, {caps?})` (`compose_line` in Python) is the one way to write a line: the schema's order, `dmm` derived whenever a size is stated (a stated one more than 2 mm off is refused), every field the bus requires, the panel's own whole-line refusals, a body of at most `BODY_MAX` bytes. It answers `{ok, errors, line, lacks, dropped}`: `lacks` are fields a board should state (size; `sdio` on dsi), `dropped` those the image's `setup_<key>` capabilities do not read; the touch keys go with a touch bus the image cannot open (`setup_tsck` announces both its keys). `sealLine(line)` puts `len=N` in front for the sender; add `mac=`, `fp=` and `share=` before sealing, within `LINE_MAX`.
- **Pin roles.** `lineRoles(fields)` names what each GPIO of a line does by panel.h's slot order per bus (`sck mosi miso cs dc rst bl busy`,
  `wr rd dc cs rst bl`, `de vsync hsync pclk bl`, `rst bl`; `sig<n>` on another bus), `d<n>` up to `dw`, the touch, init-SPI, expander
  and key pins, and whether the chip drives it; `PIN_ROLES` lists every role.
- **`obs/1`.** `OBS_KINDS` maps each kind to its value type and origins: one-tap `user` symptoms (`screen.blank`,
  `colour.inverted`, `image.rotated` 90/180/270, `touch.offset`, `ok`, ...), `measured` counters (`panel.frames`,
  `touch.samples`, ...) and `derived` touch kinds, which carry the version of what derived them (`rule`). Free text
  (`text`) is a person's, once per attempt, at most 200 code points. A kind is only ever added within obs/1.
- **Rules (`rules/1`).** `RULES` maps a symptom to the boolean fields to flip; `nextLine` flips each named field once
  and answers the next line, the rules used, the touch kinds it cannot fix (`BLOCKED`: the panel turns touch with
  the picture's own swap and mirror flags, so the line has no touch-only field) and the symptoms with no rule.
- **Touch evidence (HW-75).** `checkEvidence` reads the panel's `result.evidence` (screen/1): events as
  `[shown, down, up, raw x, raw y, x, y, strength, corner, hit]`, at most 24, -1 where unknown; `dpi_x`/`dpi_y`
  (HW-95's per-axis densities) are optional. `fitTouch(evidence,
  line?)` picks the one swap/mirror combination that puts the presses' controller points in their targets' quadrants
  (esp_lcd_touch's mirror-then-swap, `touchMap`/`touchUnmap`); a press without a raw point is unmapped through the
  line's flags. `evidenceObservations` turns the counters into `measured` observations and the fit, against an
  upright line, into `derived` ones (`touch-fit/1`).

## The probe's shortlist, on the server (`@lumilang/board-fingerprint/rank`, `python/board_rank.py`)

Decided 2026-10-13: the probe measures and the API ranks. `rankPinMaps(inventory, corpus)` is display-fleet's
probe/main/logic.c `pl_score_candidate()` with discover.c's shortlist and pins.c's board-file matching, over
`corpus.json` (the probe's harvested maps, 7 board files and the touch-bus references, built from display-fleet's board data bundle by
`python3 python/build_corpus.py --bundle <display-fleet>/boards/board-data.json --source <commit>` (generated, git-ignored; the board files and the order of the maps are the committed `corpus-maps.json`): each map takes its `chip`, `flash_mb`, `psram_mb` (PSRAM 0 for none), `i2c` (every part the bundle puts on an address, the touch part on its pair), `touch` pins and `aux` pins from the bundle, and a fact the bundle holds as unknown is left out, never written as none; a MIPI-DSI board file or reference board is a map too, with the backlight as its signal pin; `library/corpus-changes.txt` lists what each bundle build changed).

- The inventory is `{chip, pins: {gpio: {state, mv, mv_up}}, panel_class, taken, touch_bus, backlight, i2c}`:
  `inventoryFromRecord(record, answers?, lines?)` reads it from a record's pins (a v2 record's millivolts in hundreds) and
  the `tech` answer. `i2c` is the scans of the console `lines` and the record (`./device`) and `touch_bus` the pair a
  touch-class address answered on (an expander, RTC or PMU alone is no touch bus). The ranker, `lineFit` and the agreement judge by the pair
  `touchAnswer()` names instead: a touch part by `classifyAnswer()`, so a bare 0x38 names no board file and removes no map.
- A map is impossible on a reserved (a console UART pin without a line over UART0 is unmeasured, not reserved) or unmeasured pin, a pin an answer took, a bus the chip
  cannot drive (a P4's board is still offered when its chip and I2C answers agree, with `probe_draws: false`, MR-55; a row also carries `drivable: false` when no firmware here drives its controller on its bus, SRV-95, information only) or too few pins; otherwise it scores 2 per loaded signal pin and 1 per loaded data pin (a data pin held low neither rules out nor scores). E-paper cuts
  the parallel buses, a touch bus naming one board file puts it first and cuts maps that disagree with it, the board
  files every pin of which reads wired, with at least `MIN_CREDITED_PINS` of them credited, go next (`pin inventory`), then the corpus by the measured aspects agreeing (`touch_pins`, `i2c`, `pins`, `strap`; chip and memory sizes only demote), a touch part confirmed on the pair its
  file or a reference states (the part's address answered there; a matching identity read counts more, and leads the pin-inventory files), score, a touch-bus reference, then id; a found backlight (the pin one map's white lamp trial lit alone, `lampFound`) keeps only maps that put it there unless that empties the field; the others are in `ruled_out` as `by: "pins"` with `found`. At most
  `TRY_LIMIT` (6). `rankPinMaps(inventory, corpus, { exclude: [id, ...] })` leaves those ids, and every entry listing one as an alias, out of the corpus first (an evaluation holding a board out); a board file marked `probe: answer_key` is ranked like any other. With nothing drivable left, `out_of_reach` names the best map on a bus the chip cannot drive.
- `agreement(inventory, boardFile)` (`agreement/1`): a board is offered only when its file does not contradict what was
  detected. Per aspect `agree`, `contradict` or `unknown` (a side does not state it): chip, flash and PSRAM size (within
  `MEMORY_TOLERANCE_MB`, PSRAM against none is a contradiction), `touch_pins` (a declared touch pin reserved or unmeasured),
  `i2c` (a touch part answered on another pair than the one the file states; a file that states none is unknown; the declared pair scanned clean after power and
  reset were tried; `agree` when a device answered on a pair the file states or at an address the file declares on that pair), `pins` (the map's rule failed; `agree` when `MIN_CREDITED_PINS` loaded pins outside `COMMON_PINS` credit it, which is what scores), `strap` (never declared:
  `unknown`). Any contradiction moves the board to `ruled_out` as `{id, by, why, aspects, source: "board file"}`; the rest
  are ordered as above, and each candidate carries `agree`, `weak`
  (under `WEAK_BELOW` agreeing aspects) and `aspects`. What answered is classified by `i2c_parts.json` (`classifyAnswer(address, identity)`, one table for both languages):
  a codec, expander, RTC or sensor never contradicts, and 0x38, 0x24, 0x3b and 0x40, which a touch part shares with them, are `ambiguous` until an identity read names one.
  An answered address that the file declares on that pair agrees, whatever its class, and `i2c_weight` (1 to 3, `addressRarity()`: 3 when 4c <= T, 2 when 2c <= T, else 1, for c of the T boards declaring I2C devices) breaks ties after score, so it never outweighs a pin.
  A file contradicts only by a declared part whose class an identity read there denies, or, when it says `i2c_complete: true` (default unknown; `build_corpus.py` copies it from the bundle), by an answered address it does not declare on that pair.
- `rankPinMaps(inventory, corpus, {explain: true})` (`rank-explain/1`, `vectors/rank_explain.json`) adds why: per candidate the evidence of each aspect (record value beside the board file's, pins loaded or failed with the rule, I2C addresses seen against declared), the score points per aspect, the comparison that put it above the next board (`above`: step, both values, the steps equal before it), the aspects the record leaves unmeasured with what would measure them (`touch_sig`, `record.*`) and a one-line `summary`; in `explain` the matcher version, the corpus hash (`corpusHash()`, FNV-1a 64 of its canonical JSON) and the first `EXPLAIN_CAP.RULED_OUT` ruled-out boards, closest first. Numbers and ids only, I2C addresses at most `EXPLAIN_CAP.ADDRESSES` a list; what is cut is counted in `explain.truncated`; under 16 KB a ranking. The ranking is the same with or without it. Not in the C twin (`probe/main/logic.c` ranks locally, without agreement).
- `test/rank.test.js` holds it to the shortlist the owner's ESP32-S3 run printed (`vectors/inputs/rank_run.json`,
  its record), and `vectors/rank.json` holds both languages to each other.
- `designDistance(a, b)` (`design/1`): how far two records' boards are apart by decay alone, as the share of shared pins (straps included, at least 6) whose class differs with `m` read as `n` and a held pin split by its pin class's direction (H/L).
  `DESIGN` holds provisional cuts from research/scan-overlay-2026-10-13: same unit at most 1 pin in 29, same model 0.1 (a proxy:
  no two units of one model were scanned), different design 0.4. The bench: repeats 0, designs 0.74-0.90.
- `i2cPairs(record, corpus)`: the touch-bus pairs the corpus's references use on this chip, most boards first; USB-Serial-JTAG in
  use drops pairs on the native USB pins, a CH340 bridge (1a86:7523) puts 19/20 first. Only as good as the references in
  `corpus.json`.
- `electricalDistance(a, b)` (`electrical/1`): the other, independent stream (research/scan-overlay-2026-10-13/electrical): per pin
  both measured, the state class (H/L carry the held direction; analog, active and unstable are half apart), and millivolts only
  when both records share source and firmware (another read path moves them by up to 0.9 V). `ELECTRICAL`: same model under 0.15
  (proxy), different design from 0.48. Bench: repeats 0-0.086, designs 0.48-0.92. Never summed with `designDistance`; both answer
  `different_chip` across chips. Pull-strength bins need the raw scan; the idle level is in the record's decay section.
- `sameBoard(a, b)` (`same-board/1`): the fleet API's perfect match: chip, flash size, PSRAM size and mode agree, decay says same
  unit or model and the pin readings same model, each stream on its own; `unit` adds decay same unit at most `SAME_BOARD.UNIT_MAX`
  (0.03) apart. `why` names the first difference.
- `lineFit(fields, inventory)` (`line-fit/2`): a setup line's display pins scored against the probe's inventory as the shortlist
  scores a map, plus the measured touch bus and backlight; how the API checks a candidate it did not rank itself (an AI hypothesis).
  A line with no touch pair on a board whose touch part answered fits less `LINE_TOUCH_PENALTY` (a resistive variant shares its map).
- `rankLayouts(inventory, corpus, {exclude, answers, attributes, limit})` (`layouts/1`, SRV-38): the corpus maps as pin layouts
  (`board: null`, `source: "layout"`) for when no board is recognised or every board file is ruled out: eligible by the chip a map
  states, a bus the chip can drive and no reserved, unmeasured or taken pin; flash, PSRAM and touch in the board file are ignored.
  Ordered by loaded-pin score, then the owner's answers as `driveOrder()` does (SPEC.md); at most `LAYOUT_LIMIT` (8, one task consent).
  `vectors/layouts.json`, `test/layouts.test.js` (the owner's CrowPanel 1.28, 16 MB flash, in no corpus file).
- `confidence({aspects, margin, leader, perfect})` and `rankConfidence(ranked, {perfect})` (`confidence/1`, SRV-68): `high` only for
  a perfect match; `medium` only for the leader of an `{explain: true}` ranking whose `above` step is `evidence` or `touch_confirmed`,
  with `touch_pins` or `i2c` agreeing and nothing contradicting; else `low`. `basis` counts only measured aspects (chip, flash and
  PSRAM agree from silicon alone); `tie` when the id decided; `pct` stays null until a held-out backtest holds. `vectors/confidence.json`.

## I2C answers as board evidence (`@lumilang/board-fingerprint/device`, `python/board_device.py`)

`device/1`, held to `vectors/device_evidence.json` (corpus boards and recorded runs in `vectors/inputs/device.json`). Ranking only.

- `i2cScans(lines, record?)`: one scan per pair, by sda then scl, from the `i2cscan` with the most evidence (ok before any other outcome, more addresses, more rail tests tried; never the last or the first to arrive), else stage-2 `i2c` hits, else the record's `i2c`; addresses
  as a record writes them (`5d`), `tried` the rail tests run on the pair before its scan, `seen` the unconfirmed addresses of an `implausible` (dense) bus. `touchBus(scans)` / `touchAnswerBus(scans)`: the pair a touch part answered on, chosen from all scans: one with an address only a touch part uses (or an identity naming one) before one with only a shared address (0x38), then `i2cscan` before stage 2 before the record, then the lower sda and scl.
  A `seen` list is weak evidence in the ranker only: three declared parts on its pair agree at weight 1 (`i2c_seen`), and it never rules a board out.
- `deviceEvidence(scans, board)` against a reference-corpus board (display-fleet `board-corpus.json`): agree when a pair it uses
  answers, its touch part or another part it names (expander, PMU, RTC, codec, IMU) answers where it puts it, an identity read agrees;
  contradict when another touch part answers on its touch pair, a touch part answers on a pair it does not use while its touch is
  elsewhere or on SPI, or its touch pair scans clean with no reset, supply or expander left untried (`DEVICE_WEIGHT`: silence counts
  least). Refused scans are unknown. GT911 0x14 and 0x5D are one part. `addressTable(corpus)` names the parts an address could be
  and the boards that place one there.

## Pin repairs from corpus peers (`@lumilang/board-fingerprint/repair`, `python/board_repair.py`)

`repairCandidates(record, board, symptoms, corpus, lines?)` proposes pin changes for a chosen board whose trial failed; `touchControllerOrder(board, corpus)`
ranks the touch controllers (families only) its peers use. Peers share the display controller, bus and size (either way round) and, for pins, the chip the
record measured. Held to `vectors/repair_candidates.json` and `touch_controller_order.json` (corpus cut in `vectors/inputs/repair.json`).

- A symptom (obs/1) names a class: touch (`touch.none`, no answer, errors, no samples), backlight, display control (spi and i80 only). `REPAIR_CLASSES`
  is the table; each class is one unit read whole from one peer, never a pin from two. Display data and sync pins, power enables and anything unlisted are not repaired.
- Each candidate is `{change: {field, from, to}, pins, why, class, peers, drives}`, most peers first. `field` lists setup-line pin roles (`bl_low` included), `from` the board's
  values, `to` the peer's (-1: none); `drives` are the pins the trial drives, for the consent card. No peers, no symptom or no difference gives none.
- A unit is dropped for a flash or console pin, 19/20 on S2/S3 without UART0 input, a pin the board file gives the
  display or another device, a pin used twice, a pin the record measured reserved or does not list, a touch pair other than the one that answered, or one scanned clamped or reserved.
- Not in the table: the claimed-board field of a session (the API's), the matcher, the shortlist and the decay.

## The next owner step and the elimination ledger (`@lumilang/board-fingerprint/choose`, `python/board_choose.py`)

`chooseStep(state, actions)` picks the action with the most information per owner second, no-drive actions first; `ledger(record, candidates, rules)` lists every excluded board with its rule and class (hard, soft, defect); `validateChoice` refuses a choice outside the whitelist, without consent, an I2C write before a board is selected, or a reopen of a hard or unknown exclusion. Only `declared` and `measured` facts reach `aiView`, so a board we scanned reads like any other. The contract is the header of `choose.js`; held to `vectors/{choose,ai_view,ledger,ledger_class,validate_choice}.json`.

## The rail phase's next step (`@lumilang/board-fingerprint/rail`, `python/board_rail.py`)

`railStep(ctx)` answers the one test the probe runs next, from its records so far (decided 2026-10-13: the API decides, the probe
executes). `ctx`: `{chip, con, pins (an inventory), lines, display, learned, power_enable, touch, setup_lines}`. It reads the records
as display-fleet's probe writes them (`probe/test/vectors/primitives.json`): `i2cscan` per pair, `step` (with `asked` and `pairs`),
`touch_reset`, `expander_step`, and `expander` blacklists. `test.command` is the console line the probe runs (rail/5).

- A pair where something other than an expander answers: `done`. One test that brought a pair up: `found`; a pair the probe refused
  before and scans while a pin is held counts, though no chip answers it (its lines rose).
- An expander (PCA/TCA9554, TCA9555/XL95xx, AW9523, CH422G) on any read pair comes first: `expander_search` switches its pins one at a
  time, ordered by `expanderPrior(setup_lines)` (the pins catalogue lines' `expio=` give lcd power, then touch reset, lcd reset,
  backlight), skipping pins tried and pins a latch reset blacklisted.
- A clamped pair, or one stuck low that no ADC read near ground (without an ADC an unpowered part's clamp reads 0): `power_search` (learned and
  board-file enables, those whose `pairs` name a clamped pair first, then halving the safe pins at one level, at most `GROUP_MAX` (8) at
  once, then halving inside a group that raised one). A step scans up to `PAIRS_MAX` (4) clamped pairs, one per two pins, none holding a
  pin it drives, the pairs board files name first. `may_drive` lists every pin the search may still drive, for the question asked before
  the first try. High and silent, or such a low pair once its supplies are spent: `reset_search`
  with `touchrst`, the resets board files give on this pair, then on any pair, then safe pins a pull-up holds high, INT from the board
  file held low (a GT911 then answers at 0x5D). Nothing safe left: `exhausted`.
- Never driven (`unsafePins`): the pairs under test (in a power search: those the step reads, and a bus where something answered), reserved or unmeasured pins, native USB in
  use, the display bus of the board the shortlist names, and pins the backlight tier calls `driven` or `never`.

`statedTouchStep(ctx)` (DEC-170) tries the touch shortlisted boards state before a board is selected: an SPI set read at rest (`xpt2046 ... rest=1`), then a stated reset (`touchrst`, its enable held by `pwr=`) or enable alone (`step`); a pulsed pin only when measured free or held and no strap, and never for a board the record contradicts; `refused` names each pin left out.

`lampStep(ctx, corpus)` orders the lamp search (HW-76, decided 2026-10-13): every safe pin, not only pins a map names, by the catalogue
prior (corpus maps with their backlight on that pin, a shortlisted map counting ten), then free, pulled and unknown tier and pin
number; never the shown map's bus, its power enable or the live touch bus; strap pins are searched (DEC-161); `groups` of at most eight.
Without `ctx.map` nothing is drawn: each group is held alone with `white=0`, blinking, high then low, and halved as below (the glass
shows at most a faint glow, so the person is asked about blinking). With `ctx.map` {id, line} and
the probe's `lamp` records in `ctx.lines`, `search` is the white-first step (probe HW-86): the map alone drawn white (`map_trial`);
lit, nothing driven tells `always_on` from `map_lamp`; dark, the groups held high with it white (`group_search`), then held low (an active-low lamp), then the lit group
halved to one pin at its level (`halving`, `found` with its `level`); `exhausted`, `lost` (answers contradict), `no_frame` (the map did not come up), `no_map` (the map's id or line does not fit the console),
`skip` (`ctx.tech` oled, amoled or e-paper). A question whose record has answer null (timed out) is neither lit nor dark: it is asked once more, the same
commands with `search.test.retry` 1; unanswered twice the kind is `unanswered_twice`, no test, nothing driven. `search.test.commands` are the console lines, `lampMapLines` staging the map (its colour order, byte swap and window gap included, for the probe's `draw`) in 95-byte
lines, and `search.test.question` the person's question. A step that has something to blink carries `blink` true and `blink_ms` (the group blinks, with no
pins the frame does; the nothing-driven check stays steady) and `level`; the answers are lit (blinking, or lit), dark, steady (lit, not changing: not the lamp
when a group blinks, lit when nothing is driven) and again, which is a request and no answer. vectors/rail.json and lamp.json.
