# SRV-68 — Every candidate and session states a coarse confidence that only discriminating evidence raises, and no percentage until a held-out backtest holds

## need

Agreement counts rise on chip, flash and PSRAM alone, so a wrong board can look well supported (a bench unit got an e-paper
board with three agreeing aspects). An owner deciding whether to trust a guess needs a level that only evidence telling
boards apart can raise, and that never claims more than the data has shown (decided 2026-10-16, DEC-165).

## accepts

- `confidence()` and `rankConfidence()` (`confidence/1`) in lumilang-tools board-fingerprint give `{level, basis, tie, pct, tier}`: `high` only for a perfect match; `medium` only for the leader whose margin over the next is decided by measured evidence or a confirmed touch, with touch pins or I2C agreeing and no aspect contradicting; `low` otherwise (`test/layouts.test.js`, `vectors/confidence.json`, JS and Python)
- `basis` names only measured aspects (touch pins, I2C, pins, straps); chip, flash and PSRAM never count; `tie` is true when the order was decided by id alone
- the owner's CrowPanel 1.28 and WZ2432R024 read `low`; the CrowPanel 7.0, whose own board leads on a confirmed GT911, reads `medium` (`test/layouts.test.js`)
- `pct` is null and `medium` is not shown until a held-out backtest holds at least one true `medium` per 20 units and no false one (no test yet)
- the candidates answer carries `confidence` per candidate and per session (no test yet)

## note

Design: DEC-165. Host vectors only; `medium` has 0 positives in the data so far.
