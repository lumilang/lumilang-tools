# SRV-63 — A shortlist the matcher returns says why it is in that order and what it ruled out, as bounded numbers and ids

## need

A session that picked one board over another can only be explained by re-running the matcher in a debugger. The ranking has to carry its own reasons: which evidence each aspect used, what each added to the score, which comparison put a board above the next one (a weak board with score 12 below a stronger one with score 10), what was ruled out and why, and what was not measured that would change the order.

## accepts

- `rankPinMaps(inventory, corpus, {explain: true})` gives each offered board, per aspect, the verdict, the record's value beside the board file's (pins loaded or failed with the rule, I2C addresses seen against declared) and the points it added to the score; order and scores are byte-equal with explain off (`vectors/rank.json` unchanged)
- each board names the comparison that put it above the next, both values and the steps equal before it, the aspects the record leaves unmeasured with what would measure them (`touch_sig`, `record.*`), and a one-line summary
- the result names the matcher version and the corpus content hash and keeps the closest ruled-out boards with rule and evidence; the JavaScript and the Python twin agree on `vectors/rank_explain.json`
- numbers and ids only (no MAC, SSID, IP, host name or console text); at most 8 ruled-out boards and 8 I2C addresses a list, the cut counted in `truncated`, under 16 KB a ranking
- breaking the tie-break order fails a golden (`test/rank_explain.test.js`, a mutated copy of the matcher)
- explain is trace-only: the AI input builder does not read it (a test in lumilang-fleet-api; SRV-57)

## note

Host tier only: lumilang-tools tests and vectors, no board and no deployed API. The C twin in probe/main/logic.c ranks locally without agreement and has no explain. Sessions recorded before this carry no explain.
