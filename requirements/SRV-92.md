# SRV-92 — Every number, gate and switch of the board ranker and of the offer layer is a bounded parameter whose default is production's behaviour

## need

A change to the ranker is judged by the unknown-board simulation (SRV-87), and a study of one number (the
dense-bus match count, the pin credits, the shortlist length) should not have to patch the ranker's source to
vary it. The ranker's constants, gates and switches are one named, bounded parameter set; production never
changes it, so what a study measures is the code that ships.

## accepts

- `rank.js` exports `RANK_PARAM_SPEC`: every parameter with its kind, closed range or permutation, default and a one-line meaning, `rankParams()` for the set in force, and `setRankParams(overrides)`, which throws on an unknown name or a value out of range and restores the defaults for a name not given
- the defaults reproduce the previous behaviour: the hash of the ranking (explain on) of every synthetic scan and of its four I2C variants, leave-one-out and not, on the shipped corpus is the same before and after (`scripts/eval/dumprank.ts` in lumilang-fleet-api), and the golden vectors, the explain goldens and the Python twin's tests pass unchanged
- no production call sets a parameter; `board_rank.py` reads none and ignores a non-default value
- `rule_out_reserved` (a reserved or unmeasured pin read rules a map out) is a parameter so a study can show what it costs, and no optimiser varies it: it protects the probe
- the offer layer after the ranker has its own bounded set with production's defaults: shortlist length 8, tie margin 2, tie limit 6; the simulation reads it, the HTTP routes keep the constants

## note

Host tier only. The refactor was measured neutral on 2026-10-18: 1920 rankings hashed the same before and after, on the shipped corpus and on an enriched one. Does not move any ranking number; the I2C experiment of SRV-94 and later studies use it.
