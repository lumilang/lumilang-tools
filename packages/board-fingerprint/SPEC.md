# Board matcher: technical specification

Scope: the matcher of `@lumilang/board-fingerprint` (JS `index.js rank.js device.js repair.js choose.js`, Python twin `python/board_*.py`) and its consumers in lumilang-fleet-api (`src/boards/*`, `src/setups/*`). Record grammar, rail, lamp and setup-line are out of scope (probe/FINGERPRINT.md, README). Derived from code at lumilang-tools a46462b and lumilang-fleet-api 1d4c4ff, the tests, vectors and decisions DEC-130..147. Tags: **O** observed in code or test, **D** intended by a decision or design report, **I** inferred. `MISMATCH` and `UNSPECIFIED` are listed at the end.

## 0. Completeness checklist

| Topic | Where |
|---|---|
| Inputs: record, inventory, board files, library | 1 |
| Constants | 2 |
| Scoring, exclusions, I2C weight, shortlist, decision | 3 |
| Certainty tiers, unit-leak guard | 4 |
| chooseStep, ledger, validateChoice, aiView | 5 |
| Output schemas | 6 |
| Twins, vectors, goldens | 7 |
| Rule registry `rules.txt` (started: MR-51 only) | 8 |
| API consumers: steps, trace, AI contract, caps, migrations | 9 |
| Evaluation protocol, ship criteria | 10 |
| Conformance map | 11 |
| Open items | 12 |

## 1. Inputs

- **Record** (v2, v3, v4; `parseRecord`): `chip`, `flash{mb,mfr,dev}`, `psram{mb,mode,vid,src}`, `strap`, `usb{vid,pid}`, `con{u0,usj}`, `pins` (per GPIO class `F H L A X U O R B N`, pull bits, millivolts, `spread`), `decay` (raw cells, classes derived, `m` read as `n`), `i2c[{sda,scl,a[],id{},src}]`, `user` answers, `race` (stored, never ranked). O.
- **Inventory** (`inventoryFromRecord(record, answers, lines)`): `{chip, flash_mb, psram_mb (0 = none), pins{gpio:{state,mv,mv_up,mv_both,spread,decay}}, panel_class ("epaper" only from answer tech), taken[], touch_bus{sda,scl}|null, backlight|null (the pin a lamp trial found, from the probe lines), i2c[scan]}`; the panel size is in no record or answer, so it is not ranked. A scan is `{sda,scl,outcome,a[],id{},source,tried[]}`; sources `i2cscan` > stage-2 `i2c` > record; a later `i2cscan` of a pair replaces earlier ones. O.
- **Board files** (corpus.json, built by `build_corpus.py` from display-fleet's board data bundle `boards/board-data.json`): `boards[]` `{id,bus,controller,w,h,sig[8],data[16],data_width,touch[sda,scl,int,rst],chip,flash_mb,psram_mb,module?{fixed,source},i2c[{sda,scl,addr,part}],i2c_complete?}`; `candidates[]` (pin maps, same plus `aliases`; an answer key carries its `touch` pins and its file's `i2c` devices, so a touch part answering on its pair agrees and confirms); `refs[]` `{id,aliases,mcu,touch,sda,scl}`. `probe: answer_key` board files (the owner's evaluation boards) are in `candidates[]` like any other and ranked like any other; only `rankPinMaps(inv, corpus, {exclude: [ids]})` leaves one out (an id or an alias an entry lists, from `boards`, `candidates` and `refs`), which a leave-one-out evaluation passes. They are not in `boards[]`: a file naming a touch bus would cut every other board on it. The AI never sees them (DEC-148). `module: {flash_mb, psram_mb, fixed, source}` is optional in a board file or reference entry; corpus.json keeps `{fixed, source}` only for `fixed: true`. O.
- **Library** (`library.json`): `{format:"board-fingerprint-library",v:1,version,sha256,boards{id:{samples[{sample,unit,prov,fp}]}},catalogue[{id,chip,vendor,name,sku,attrs{shape,tech,diag_in,touch,res},aliases?}]}`. A bad sample fails the load. O.

## 2. Constants (one table)

| Name | Value | Why |
|---|---|---|
| `T_MATCH` / `T_MARGIN` / `T_NEW` (centibit) | 300 / 200 / 0 | best beats unseen by 8x, runner-up by 4x; fitted in simulation |
| `MIN_LOADED`, `MIN_DECAY` | 4, 6 | fewer pins carry no evidence |
| `A_F_LINE_MV`, `A_F_BAND_MV` | 2900, 50 | probe's A/F line; 7-inch pins read 2872-2918 |
| `PULL_B_PCT` | 105 | pulled rise within 5% of median is class b |
| `MV_DIFF` | 3 (hundreds mV) | resistor spread between units |
| decay `diff` / `diff_mixed` / `cap` | -70 / -35 / 140 cb | float class costs; half across unlike methods; two classes max |
| i2c `same` / `diff`; strap `same` / `diff` | +140 / -272; +196 / -487 | estimated, bench-fitted |
| prior `new_min`/`new_max` | 0.1 / 0.9 | clip of Good-Turing missing mass |
| `Q_MIN_GAIN`, `Q_MAX`, `Q_MAX_OPTIONS` | 0.1 bit, 4, 8 | question must be worth a person's time; cheap, no drive and no consent |
| `SIZE_SIGMA`, `SIZE_FLOOR`, `SIZE_SNAP`, `DRIVE_TOP` | 0.29, 0.1, 3 %, 3 | size score width and floor; snap to a printed size; boards offered for driving first |
| `W_DECAY W_I2C W_USB W_STRAP`, `T_UNIT`, `T_PINS`, `T_DECAY` | .5 .3 .1 .05, .15, .4, .8 | distance weights; seen-unit, cluster, outlier cuts (outlier = 2x T_DECAY) |
| `MAX_CANDIDATES`, `RECORD_MAX_BYTES` | 10, 3584 | answer and record size bounds |
| `MARGIN_X`, `MARGIN_ADD` | 1.5, 0.1 | defined, unused by any code (O) |
| `TRY_LIMIT`, `MIN_CREDITED_PINS`, `COMMON_PINS` | 6, 3, S3: 19 20 38-48 | probe's shortlist; loaded pins outside COMMON_PINS a map needs before any scores, and the pins every S3 loads that credit none (MR-52) |
| `MEMORY_TOLERANCE_MB`, `WEAK_BELOW` | 1, 2 | size rounding; agreeing aspects under 2 is weak |
| `RANK_PARAM_SPEC` (rank.js) | 35 names, each with range and default | the ranker's numbers, gates and switches, among them `TRY_LIMIT`, `MIN_CREDITED_PINS`, `MEMORY_TOLERANCE_MB` and `WEAK_BELOW`; defaults are production's; `setRankParams()` is for studies, `board_rank.py` ignores a change (SRV-92) |
| backlight tier mV: ground / lift / floor / ceil | 150 / 2000 / 250 / 2900 | pl_backlight_tier of the probe |
| `DESIGN` MIN_PINS / SAME_UNIT / SAME_MODEL / DIFFERENT | 6 / .035 / .1 / .4 | decay share; same-model is a proxy |
| `ELECTRICAL` MIN_PINS / SAME_MODEL / DIFFERENT / FULL_SCALE_MV | 6 / .15 / .48 / 1650 | pin-reading stream; provisional |
| `SAME_BOARD.UNIT_MAX`, `LINE_TOUCH_PENALTY` | .03, 4 | authorises a deletion; two signal pins |
| `DEVICE_WEIGHT` PAIR TOUCH PART IDENTITY ADDRESS ELSEWHERE SILENT | 2 3 1 1 3 2 1 | silence counts least |
| `MIN_GAIN_BITS`, default reliability, default don't-know | 0.2, 0.9, 0.02 | chooser |
| API `DIFFERENT_BOARD`, `TIE_MARGIN`, `TIE_LIMIT` | 0.59, 2, 6 | closest bench pair of 3 boards; pin-count points; more is no help |
| API `PAIR_BATCH`, `SESSION_LINES`, lines per day | 12, 8, 30 | 12 pairs is about 40 s; offers per session |

Model weights (`MODEL`, per-pin `pins.same/diff/lam/phi`, usb, answers) are generated from `model/priors.json` by `estimate_model.py`; `--check` fails when stale. O.

## 3. Methods

**Evidence** `evidence(x, sample)`: null across chips. Per pin measured on both sides, centibits `same[r]` or `diff[r+o]` minus the background `lam` of the chip/GPIO (free) or `lam + phi[o]` (loaded); A against F within the band of the line is F/F; `U` reads as `X`. Millivolt term only for equal A/X pins. Decay: pins read on both, not declined, not held on both; each differing float letter (never the pull letter) costs `diff` (`diff_mixed` when `decay.method` differs), floored at `-cap`; one side without decay is 0. I2C: per shared pair with answers on both, `same` if the token sets (`sda/scl/addr[:id]`, GT911 0x14 folded to 0x5D) are equal else `diff`. USB by vid, strap by word. Capacity never enters. O.

**Decision** `match`: board `L` = prior + best-sample evidence + answer evidence. A sample without an I2C scan takes the i2c term of its board's best scanned sample. `insufficient` below MIN_LOADED loaded pins; `new` if best - unseen < T_MATCH (next step decay if it can, else questions); `ambiguous` if others lie within T_MARGIN; else `match` with `unit: "seen"` when `d < T_UNIT`. Only same-chip boards with pins play. O.

**Distance** `distance(a,b)`: pins cost 1 (F against loaded), 0.5 (other class change, X against any, A/X mV change) over loaded count, plus 0.5 x share of differing decay classes, `W_I2C` x Jaccard of tokens, `W_USB`, `W_STRAP`. Infinity across chips. Drives `d`, promotion clusters and API `DIFFERENT_BOARD`. O.

**Exclusions** (agreement/1, `rankPinMaps`): a board file is ruled out, never offered, on any contradiction: chip; flash or PSRAM beyond 1 MB (PSRAM against none is one) only when the file has `module.fixed: true` with `module.source` `datasheet` or `shop` (MR-2; otherwise the aspect reads `contradict`, `memory_off` counts it, and it costs a board that is weak even if its sizes matched 2 points where pin scores are compared and then breaks a tie before `i2c_weight`); a declared touch pin reserved/unmeasured (a reserved console UART pin is unmeasured unless the record's `con.u0` is true; the classic ESP32's input-only pins, 34 up, never count); a classified touch part on another pair than the one the file states (a file that states no touch pair is unknown, never contradicted); the declared touch pair scanned clean after `power` (and `reset` if the file has a reset) were tried; a declared part whose class an identity read denies; with `i2c_complete: true` an answered address it lacks. Map-level: a pin reserved/unmeasured/taken (a console UART pin the probe reserved is unmeasured, never evidence, unless `con.u0` is true; a data pin held low neither excludes nor scores), a bus the chip cannot drive (P4 none, rgb S3 only, i80 not on C-series), e-paper answer drops i80/rgb. Unknown is never a contradiction. O.

**I2C classification** (`i2c_parts.json`, `classifyAnswer(addr, identity)`): `touch`, `peripheral`, `ambiguous` (0x38, 0x24, 0x3b, 0x40 until an identity read names one), `unknown`. A shared address alone never counts as touch for agreement. Any answer on a pair the file states (its touch pair or a device's pair) agrees. `i2c_weight` 1..3 by rarity of the address over boards declaring I2C (3 if 4c <= T, 2 if 2c <= T); tie-break only, after score. O.

**Shortlist order**: the one board file the measured touch bus names (and maps of other bus or size cut, save one whose facts put touch on that pair), then board files whose claimed pins all read wired and credit the map ("pin inventory", MR-53), then corpus maps by the measured aspects agreeing (touch_pins, i2c, pins, strap: a file that states no flash or PSRAM is never below one that does; chip and sizes demote only through exclusion and `memory_off`), touch part confirmed on the pair its file or a reference states (2 with a matching identity read, 1 by address; a confirmed map also goes before the pin-inventory files), score (2 per credited loaded signal pin, 1 per data pin; a pin in COMMON_PINS credits nothing and fewer than MIN_CREDITED_PINS credits score 0, MR-52; a board that is weak even if its sizes matched less 2 per flash or PSRAM size that differs; listed sizes are unreliable, so no other board pays), fewer flash/PSRAM disagreements (`memory_off`), `i2c_weight`, reference naming it, id. The backlight pin a white lamp trial of one map lit alone (`lampFound`, MR-10) keeps only maps with that pin, backed out if it empties the list; the others are ruled out as `by: "pins"` with `found`, never rewritten. At most TRY_LIMIT. Nothing the probe can draw on: `out_of_reach` names the best map it cannot. On a P4 whose probe reports no bus (`draws: []`; one that reports a bus is believed, for the buses its chip has a peripheral for, HW-153; a probe that reports nothing draws spi, i80, rgb and dsi there as on every chip) a map is offered only when its file agrees on chip and on I2C, marked `probe_draws: false`; the draw path (`probeDraws`, `rankLayouts`) stays refused (MR-55). A row also carries `drivable: false` when no firmware here drives its controller on its bus of the scanned chip (`firmwareDrives`, SRV-95); both keys are information, absent when true. O.

**Repair** `repairCandidates(record, board, symptoms, corpus, lines)`: classes touch-i2c, touch-spi, backlight, display_control; each a whole unit from one peer (same controller, bus, size, chip), never spliced. Dropped when it hits flash or console pins, a strap or native USB (unless the file already has it in that role), a pin claimed by another device, unmeasured or unsafe, a pin twice, or a touch pair the scans contradict. Ordered by peers, then class, then pins; each lists `drives` for the consent card. `touchControllerOrder` ranks peer controller families. O.

**Near design / same board** (API-side use): `designDistance` (decay share, verdicts same_unit, same_model, unsure, different_design, insufficient), `electricalDistance` (pin classes, mV only on equal source and firmware), `sameBoard` = chip, flash, PSRAM equal, decay same unit or model, pins same model; `unit` adds decay d <= 0.03. O.

**Answers and questions**: `chooseQuestion(pool, asked, model, measured)` picks the highest `gain x (1 - pdk)` >= 0.1 over the questions not asked and not measured (shape, tech, touch, diagonal, resolution), at most 4, answers end in `dont_know`, `left` is the expected candidates left. The size question offers marketed sizes (`MARKETED_SIZES`: each trusted diagonal snaps to the nearest within `SIZE_SNAP` 3 %, only sizes that occur, at most 7, plus `other`; never a value like 6.94) and `sizes` carries them; a question the candidates do not differ in is not asked. A size answer ("7") scores a board `max(0.1, exp(-ln(a/b)^2 / (2 x 0.29^2)))` for its recorded diagonal b as it is (7 against 6.94 is 0.9996, against 5 0.51, against 4.3 0.24, against 3.5 or 2.4 the 0.1 floor), a centibit weight `100 log2(score)`; no data-quality weighting, and the marketed sizes only label the options: nothing writes one into a dpi or setup field. `attrs.diag_src` is carried for the explain output only. The other answers add `model.answers.w[t][a]` centibits (a diagonal bucket id tolerates 0.2 in). `answerEffects` lists each answer's weight per candidate; `driveOrder` sorts by pool weight x 2^(weights/100) and offers `DRIVE_TOP`; `ownerContradicts` removes a board (class `hard-by-owner`, never reopened) on a fact its file states: a round board against a non-round shape answer or the reverse, e-paper against not e-paper, touch yes against no, a typed size more than `SIZE_HARD` (10 %) off its inches or a bucket 0.2 in outside it; a fact the file does not state never removes, resolution only weighs, and when every board would go none is removed (`fallback: true`, the weights order them), and `ownerConflicts` reports it against a measured panel class. Only the catalogue's declared attributes feed it, never a scan (DEC-148). O.

## 4. Certainty tiers and the unit-leak guard

D (certainty design, none implemented): claims are about the PCB family, not a SKU. Tier `unverified` (today), `bench`, `field`; a number is shown only at tier >= bench, as the one-sided 95% lower bound, capped at 0.99, from held-out units (0 errors in 59 units gives 95%). `p` and `p_new` from `match` are scores, not probabilities. O/I: today a library sample of the same unit is the only sample, so `unit: "seen"` and `d` are re-scan figures; no code refuses to count them. Guard (D): replay and calibration use held-out units only; `proven` labels only. Certainty never lifts consent (DEC-131, DEC-134).

## 5. Chooser, ledger, validator

**chooseStep(state, actions)**: candidates are viewed through `aiView`; stop with `no_candidates`, or `one_class` when one candidate or all share a non-null `config`. Each action with unrevealed facts is scored: outcome rows per candidate (reliability on the declared value, rest uniform, undeclared uniform, times 1 - dont_know), information gain in bits, expected remaining and worst block. Pick the best bits per `max(cost_s,1)` among actions >= 0.2 bit, no-drive tier first (`best_gain_per_cost`), a drive only when none qualifies (`drive_only`), else `no_gain`; ties by id. O.

**Ledger** `ledger(record, candidates, rules)`: every ruled-out board `{id, rule, evidence, class, source:"measured"}`; classes: hard (MR-1 chip, MR-2 fixed-module memory, MR-3 touch pin, MR-6 pin, MR-7 bus; anything unlisted), soft (MR-4 touch elsewhere, MR-5 pair clean, MR-8 e-paper, `i2c_address`), `defect` when the registry marks the rule. `reopenable` = ids with a soft/defect entry and no hard one. O.

**validateChoice(choice, state, actions, consent)** refusals in order: `not_whitelisted`; `i2c_write_unselected` (write before a board is selected); `no_consent` (any drive needs `consent:"candidate"` and the board in `consent.boards`); `reopen_unknown`; `reopen_hard`. A refusal means the static step runs. Each guard line is mutation-tested. O.

**aiView** keeps only facts and ledger entries with source `declared` or `measured` (DEC-144); `library`, `answer_key` and photos never reach the chooser or the AI. O.

## 6. Output schemas

```json
// match() (index.js)
{"matcher":"0.6.0","qs":2,"v":4,"library":"2026.10.13.1","decision":"match|ambiguous|new|insufficient",
 "best":"esp32-4848s040c","group":["a","b"],"reason":"pins|chip|evidence","d":0.07,"unit":"seen|new","variant":"same|other|unknown",
 "p":0.99,"p_new":0.01,"next":"pins|decay|i2c|questions|null","question":{"id":"diagonal","answers":["lt2","dont_know"],"gain":0.31},
 "candidates":[{"board":"x","L":412,"p":0.99,"e":380,"prior":-20,"answers":0,"terms":{"pins":0,"mv":0,"decay":0,"i2c":0,"usb":0,"strap":0},"d":0.07,"loaded":22,"decay":false,"variant":"same","sample":"s"}]}
// rankPinMaps(inv, corpus)
{"version":"probe-rank/2","matched":"id|null","refused":null,"candidates":[{"rank":1,"id":"x","controller":"ST7701","bus":"rgb","score":38,"source":"board file|pin inventory|corpus","agree":3,"i2c_weight":2,"touch_confirmed":0,"weak":false,"aspects":{"chip":"agree","flash":"unknown","psram":"unknown","touch_pins":"agree","i2c":"agree","pins":"unknown","strap":"unknown"}}],
 "ruled_out":[{"id":"m5dial","by":"flash","why":"...","source":"board file","aspects":{}}],"out_of_reach":null,"backlight_filter":"applied|backed_out|null"}
// chooseStep / ledger / validateChoice
{"action":"ask_diagonal","why":"best_gain_per_cost","bits":0.53,"expected_split":{"expected_left":2.25,"worst":3,"blocks":[3,3,2]},"scores":[{"id":"x","drive":"none","bits":0,"expected_left":8,"worst":8}]}
{"id":"nm-epd-420","rule":"MR-4","evidence":"...","class":"soft","source":"measured"}   {"ok":false,"reason":"no_consent"}
```

## 7. Twins, vectors, goldens

`python/make_vectors.py` runs the Python twin over `vectors/inputs/*` and the bench library and writes `vectors/*.json` (`{_note, cases:[{name, rule?, in, out}]}`); `rule` is an MR id or list. `test/vectors.test.js` runs the JS against every file and fails on any difference; `python/test_board_fingerprint.py` runs the Python against the same files and `--check`s that vectors, library, model and corpus are current. Integer centibits and `r6`/`r3` half-up rounding keep both equal. Goldens: `fixtures/golden/*.console` (probe host profiles and recorded run `dev-35984978-esp32-classic`) read losslessly by `test/golden.test.js` and `vectors/rank_inventory.json`. `rank_run.json` holds the shortlist the owner's S3 run printed. O.

## 8. Rule registry (`rules.txt`, started)

DEC-139 requires `rules.txt` with one line per rule `MR-n | stage | statement | status | vector` and `K name=value` lines; it holds MR-51 (auxiliary pins) only, the others are still listed here. Ids as designed (reports/matcher-registry): MR-1..8 exclude (chip, memory, touch pin, touch elsewhere, pair clean, map pin, bus, e-paper), 9..10 touch-bus file and backlight filter, 11 ruled_out listing, 12..13 agreement aspects and weak, 14..20 score (pins, capacity never, pin evidence, i2c, decay, mV, usb/strap), 21..23 order, 24..28 decide (match, not_recognised, ties, perfect, near design), 29..33 repair, 34..40 defects, 41..46 proposed; code adds 47 chooseStep, 48 validateChoice, 49 ledger classes, 50 provenance. Vector `rule` tags are checked for shape only. D/O.

## 9. API consumers (lumilang-fleet-api)

- **Offer order** (`POST /v1/setups/:id/candidates`, one candidate per call, `SESSION_LINES` 8): perfect match, rule-table heuristic, near designs and matcher match, board named by text, AI "sure", probe shortlist (ties removed), learned, AI "low", text suggestions. Each passes `parseLine` against the session pins; a config is never offered twice. O.
- **Not recognised**: matcher `new` and every candidate `d >= 0.59`, or a shortlist emptied by exclusions, or a tie of more than 6: answer `not_recognised{can:[choose,describe,report]}`, no catalogue board offered. **Tie**: top boards with no I2C evidence and scores within 2 are `ambiguous{boards, why}` (2..6) and not offered as a recommendation. O.
- **Step kinds today** (`step`): `scan`, `rail`, `lamp`, `draw`, `confirm`, `untested`, `none`; a step already sent is not repeated (lamp question once more). Order: scan, rail, lamp, draw, confirm. `chooseStep`, `ask` and `photo` kinds, whitelist: not wired (the vendored package lacks `choose.js`, `repair.js`). O. Plan (D): `actions(ctx)` from the same builders, ask ids diagonal, resolution, touch, tech, shape, card_slot, speaker, battery, silkscreen with page-owned EN/DE strings; unknown id shows "skip" and posts `dont_know` (DEC-141).
- **Trace kinds**: `probe, attempt, candidate, ranked, picked, note, ai`. `ai` row `{call,kind,status,reason?,cached,model,input_sha256?,tokens?,cost_micro_usd?,latency_ms?,error?}`, never request or answer. Planned `choice` and `ledger` rows: UNSPECIFIED.
- **AI today** (`ai.ts`, prompt `board-reader/3`, model `claude-opus-5-5`): kinds research, evidence, attempt, none; never blocking, only with a fingerprint, never after a perfect match. Caps: 3 calls per session, 200 a day, 20 per client, 4 photos, 5 web uses, 16000 tokens, 0.5 USD per session, 20 USD a day, 60 s. Cache by `input_sha256`, swept at 90 days. Kill switch `SETUP_AI=off` or no key. Skip reasons: off, no-key, no-fingerprint, nothing-to-read, perfect-match, budget, cost-cap (one row per repeat). Only `claude-opus-5-5`, `-5`, `-4-8` are priced; others cost at the dearest row. O.
- **AI step contract** (D, DEC-143, not built; migration 0028 is the last, 0029 planned: kinds `step`,`audit`; columns `baseline_action, chosen_action, verdict, mode, fallback_reason`). The AI sees declared facts and this measurement only (DEC-144); the page never calls a provider (DEC-132).

```json
{"action_id":"ask_diagonal","why_plain":{"en":"...","de":"..."},"expected_split":[3,3,2],"reopen":[{"board":"x","ledger_rule":"MR-2","why_plain":{"en":"...","de":"..."}}]}
```

  Validator: closed schema; `action_id` whitelisted; consent via `validateChoice`; reopen only soft/defect ledger ids (a hard reopen rejects the reply); `expected_split` sums to the candidate count; no URL or markup in text. Any rejection, timeout (6 s), cap, off or no key falls back to the static `chooseStep` with `fallback_reason` in schema, not-whitelisted, consent, hard-reopen, timeout, cost-cap, budget, off, no-key, low-gain. Caps planned: 8 calls and 0.25 USD per session, separate from evidence. `why_plain` goes to trace and support only (DEC-141). No shadow phase (DEC-143).

## 10. Evaluation protocol (D, not built)

Simulated owner answers from the truth board's declared facts; blind arm (no library samples, labels or answer keys in AI input) against static and random arms; cache off; held-out boards: families split 50/50 by hash of family id, thresholds tuned on dev only, test scored once per prompt version, answer-key boards (`dis08070h`, `dis03024h`, `nm-epd-420`) test-only. Wrong-elimination injection per soft rule. Metrics: steps to the correct config, wrong-board drives, consent violations, hard revivals (all must be 0), recovery of injected eliminations, fallback rate, cost. Ship criteria (proposed): >= 40 truths in >= 15 families; chooser >= 20% fewer steps than static; auditor >= 80% recovery with <= 5% false revivals; fallback < 5%, p95 added latency <= 6 s, p95 cost <= 0.15 USD. Roles ship independently. Offline baseline: greedy EIG resolves 69.0% of 113 declared-world truths in 1.73 steps (random 62.8%).

## 11. Conformance map

| Rule | Proof |
|---|---|
| evidence, decision, questions, decay | `vectors/evidence,match_bench,match_synthetic,questions`; `test/decay.test.js`, `rules.test.js` |
| A/F band | `test/analog_band.test.js`, `vectors/distance` |
| exclusions, shortlist, I2C weight | `vectors/rank,rank_small,i2c_address,i2c_class,ledger`; `test/rank.test.js` |
| why the order is what it is (`explain`) | `vectors/rank_explain`; `test/rank_explain.test.js` (incl. mutation of the tie-break) |
| device evidence | `vectors/device_evidence` |
| repair | `vectors/repair_candidates,touch_controller_order`; `test/repair.test.js` |
| chooser, ledger, validator, aiView | `vectors/choose,ledger,ledger_class,validate_choice,ai_view`; `test/choose.test.js` (guard mutations) |
| API ties, not_recognised, offer order, AI caps | lumilang-fleet-api `test/` (not re-read for this spec): UNTESTED here |
| certainty tiers, unit-leak guard, AI step contract, evaluation, rules.txt beyond MR-51 | UNTESTED (not built) |

## 12. MISMATCH and UNSPECIFIED

- MISMATCH: `model/priors.json` says T_MARGIN 2.0 bits is "10x"; 200 cb is 4x (`index.js` thresholds). README says `design/1`; code is `design/2` (`rank.js:326`).
- MISMATCH: vector tags use MR-36 for the A/F band and MR-34/35 on the 7-inch rank cases; the registry design defines MR-36 as a wording defect and A/F as MR-44 (`make_vectors.py:837-840`).
- MISMATCH: DEC-135 keeps scans forever; `Setups.sweep()` deletes sessions 90 days after write (`service.ts:473`).
- UNSPECIFIED: `MARGIN_X`/`MARGIN_ADD` use; trace rows for AI choices and ledger; shadow vs DEC-143 (design report plans shadow); who owns `rules.txt` K-line checks; which boards carry `module.fixed` (none does yet, so MR-2 excludes nothing).

## 13. Backtesting

Matcher constants, shortlist order, the chooser and the AI are backtested on recorded real records (DEC-150): owned-board scans, `library/samples`, `corpus.json`, `fixtures/golden/` and DEV `setups.sessions` rows from real boards. A constant or rule is set or changed with a backtest report: sample size, units per model (one unit is not a model), before/after numbers. Real data used to set a statistic is not the only data it is judged on: hold some out. QEMU readings are not real data (all GPIOs read 0 there). Simulation (simulated owner, synthetic corpus: `vectors/match_synthetic`, §10) is used only for what no real record covers, and the PR says so. The AI exception: DEC-148 keeps scan data out of the AI's input, but its outcomes are still backtested on real sessions.

Confidence (DEC-150): each backtested decision names the real data it was judged on and its size (records, units, models), what that supports and what it cannot, and one label: `backtested-real` (enough real data, held out), `backtested-thin` (real but few units or models) or `simulated-only` (no real record). Thin and simulated-only stay marked until more data exists, and the entry names the cheapest next measurement that would raise it.

