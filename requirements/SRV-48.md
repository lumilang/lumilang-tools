# SRV-48 — Every exclusion is kept in a ledger with its rule id and class; soft ones can be re-opened and none is ever deleted

## need

Boards were ruled out wrongly: a declared 16 MB flash against a measured 4 MB excluded the whole 7-inch family, and any answer on the touch pair excluded an e-paper board. An exclusion that is simply dropped cannot be corrected, audited, or mined for the rule that was wrong. Each exclusion therefore carries the rule that made it and a class: hard ones read measured facts only and are final; soft ones are doubtful and can be re-opened by a named reason; a rule the registry marks as a defect is soft by construction.

## accepts

- `ledger(record, candidates, rules)` lists every ruled-out board with `id`, `rule` (an MR id), `evidence`, `class` (`hard`, `soft` or `defect`) and `source` `measured`; hard: chip, a bus the chip cannot drive, a declared touch pin or a map pin reserved or unmeasured; soft: flash, PSRAM, touch part or pair, an e-paper answer (`lumilang-tools` `vectors/ledger.json`, `vectors/ledger_class.json`)
- an exclusion the class table does not list is hard, so nothing unknown is ever re-opened; a rule marked defect makes its entries `defect` (`test/choose.test.js` "an exclusion nobody classified stays closed and a defect mark opens it")
- `reopenable` returns a board only when it has a soft or defect entry and no hard one
- a hard exclusion is never revived by an owner answer, a retry or the AI: a choice that re-opens one is refused as `reopen_hard`, an unknown id as `reopen_unknown` (`vectors/validate_choice.json`)
- the JavaScript and Python implementations give identical results on every vector (`python/test_board_fingerprint.py`)
- a soft-excluded board is offered from no source and no pin of it is driven until re-opened; a re-opened board passes agreement without the re-opened aspect and asks consent as any candidate (DEC-134, DEC-140) (no test yet)
- the candidates answer carries the ledger, additive to `ruled_out`, with rule id and class (no test yet)

## note

Host tier: `ledger` and `reopenable` are built in lumilang-tools; the API does not carry the ledger yet. Decided 2026-10-15 (DEC-133, DEC-143). MR-34 to MR-40 stay defect until fixed. Reopen if a hard rule is found to have excluded a confirmed board.
