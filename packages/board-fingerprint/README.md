# @lumilang/board-fingerprint

**Experimental.** Board detection needs data to work: with a handful of scanned boards in the library it calls most
boards new. This package holds the board fingerprint record v1 and its matcher, the setup questions, the board
library, the identify-step texts, the setup-record and contribution builders and the promotion rule. The flashing page, Home Assistant and the fleet API use it. There are two
implementations, `index.js` (ESM, no dependencies, no DOM, nothing Node-specific; types built by `tsc` from JSDoc)
and `python/board_fingerprint.py` (standard library only). Both give exactly the outputs in `vectors/*.json`. The
contract is display-fleet's `probe/FINGERPRINT.md` (HW-34, HW-35, HW-36, HW-38, WEB-25, WEB-26, SRV-28, HA-54).

```js
import { parseRecord, loadLibrary, match, chooseQuestion, buildSetupPayload, normaliseLabel, suggestLabels,
  IDENTIFY_LINK_TEXT, promote } from "@lumilang/board-fingerprint";
import libraryJson from "@lumilang/board-fingerprint/library.json" with { type: "json" };

const { library } = loadLibrary(libraryJson);
const { ok, record } = parseRecord(line);                 // a console line, JSON text or object
const r = match(record, library, { answers: { shape: "round" }, can: ["decay", "i2c"] });
// r.decision: match | ambiguous | new | insufficient; r.candidates [{board, d, variant, ...}];
// r.next: pins | decay | i2c | questions | null; r.question: {id, text, answers: [..., "dont_know"]} | null
const body = buildSetupPayload({ client: { kind: "page", version }, record: raw, result: r, outcome, timing });
```

```python
import board_fingerprint as bf
lib = bf.load_library(json.load(open("library.json")))["library"]
r = bf.match(bf.parse_record(line)["record"], lib, answers={"shape": "round"})
```

- The record (`pins` and `decay` are compact strings, so a record fits on one console line): `validateRecord` lists
  every problem as `field:code`, and unknown keys are refused. `parseRecord` also accepts a line with a log prefix.
- The distance compares only pins that both records measured. Flash and PSRAM never enter it: they give
  `variant` (same, other or unknown). Constants are in `K`. A change to one is a minor version.
- Questions are chosen by information gain, at most three, each with `dont_know`. An answer adds `ANSWER_PENALTY` to
  every board it contradicts.
- Using the identify service records the session (a setup record); picking a board from the list sends nothing.
  `IDENTIFY_LINK_TEXT` is the one line beside "Identify my board"; `TOS_SENTENCE` the terms' usage sentence.
- Record v1 is additive: fields are only added within v1, all optional. `parseRecord` ignores a field it does not
  know and lists it in `warnings`; `knownRecord` is what is stored and sent on. Anything else is v2.
- `buildContribution` checks the optional contribution (maker, model, shop link, photo type and size) and requires
  the `CONTRIBUTION_LICENCE_VERSION` tick box. `confirmationWeight` and `promote` score soft confirmations and say
  which fingerprint → board clusters may enter the library (`PROMOTE`: QR 1.0, digits 0.5, skipped 0.25, failed
  -1.0; >= 3.0 from >= 3 sessions on >= 2 days with a QR scan, or one QR scan plus a maintainer's approval).
- `buildSetupPayload` is an allowlist. Wi-Fi, NVS, MAC, IP, host names and the like are never copied. An imported
  board configuration keeps its shape but loses secret-like keys (`secretKey`). Labels pass `normaliseLabel`.
- `library.json` is built by `python3 python/build_library.py` from `library/samples/*.json` (one sample per file,
  `prov.origin` either `bench` or `confirmed`, `unit` an opaque label, never a MAC) and `library/catalogue.json`.
  `--boards <display-fleet>/boards` refreshes the catalogue (needs PyYAML). `--promoted <export>` adds the fleet API's
  promoted clusters after re-checking the rule (at most 20 per board per build). `--check` fails when the committed file is
  stale.
- `vectors/*.json` are written by `python3 python/make_vectors.py` from `vectors/inputs/` (hand-written cases and
  synthetic scans from display-fleet's `probe/test/fingerprint_sim.py`) and the bench library. `npm test` runs both
  implementations against them.
