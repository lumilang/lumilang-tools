# SRV-51 — Every matcher rule is one line in a registry file with a tagged vector, constants live in one place, and a mutated rule fails its vector

## need

Matcher code grew tangled and over-claimed: constants are copied between the two implementations and the API (TIE_MARGIN, DIFFERENT_BOARD 0.59), and nobody can say which vector holds which rule. Mutating five matcher functions each failed one to six existing vectors, so the vectors already pin the rules; what is missing is the link from a rule to its vector. One short file lists the rules, the code points at it, and a check fails on a rule with no vector.

## accepts

- `packages/board-fingerprint/rules.txt` holds `MR-n | stage | statement | status | vector` lines and `K name=value` constants; stages are exclude, agree, score, order, decide, say, repair; status is active, defect or proposed; an id is never reused (DEC-139; no test yet)
- each case in `vectors/*.json` carries `rule: MR-n`, set in `python/make_vectors.py`; an active rule has at least one tagged vector, a defect or proposed one has none; a marker or tag naming a missing rule fails `python/check_rules.py` (no test yet)
- every K equals the code's export in JavaScript and Python, and the API's `test/boards.test.ts` reads the vendored file for TIE_MARGIN, TIE_LIMIT and DIFFERENT_BOARD; no prose repeats a number (no test yet)
- `check_rules.py --mutate` flips each active rule's marked function once and requires a failing vector for that tag; it runs nightly or before a matcher release, not in the pre-push gate (no test yet)
- precedence is exclude, agree, score, order, decide, say: a later stage never revives what an earlier one removed (a vector)
- a rule goes active only with its vector and a replay on recent real scans whose result is in the PR body
- every K is marked u (unverified), b (bench) or f (field); all are u until a tier says otherwise

## note

Precedent: `choose.js` guards are each switched off in turn and a vector must fail (`test/choose.test.js`). Decided 2026-10-15 (DEC-139); the registry sits beside the register, not in it. Reopen if the file outgrows one page of one-line rules. Open: whether TIE_MARGIN, TIE_LIMIT and DIFFERENT_BOARD move into the package.
