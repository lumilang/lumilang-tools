# SRV-96 — The ranker may score a board without asking whether the probe can draw on its bus, and a P4 board is still offered only on chip and I2C agreement

## need

The ranker excluded every map on a bus the probe cannot draw on, and withheld a P4 board unless its chip and I2C
answers agreed. Whether the probe can draw is not whether the board is the one on the desk, so the exclusion is a switch,
and the simulation says what dropping it costs: nothing it can see. The P4 rule is about pins that cannot be probed
on a P4, not about drawing, and dropping it costs the Tab5 offer.

## accepts

- `RANK_PARAM_SPEC.bus_gate` (default true) switches the exclusion of maps on buses the probe cannot draw on; with the default every ranking is as before (the hash of `scripts/eval/dumprank.ts`) and with it false such a map is scored like any other and carries `probe_draws: false` and `drivable: false` where they hold (`test/rank_params.test.js`)
- `p4_needs_chip_i2c` tests for a P4 chip, not for the probe's reach, so the only remaining readers of `probeDraws` in a ranking decision are the default-on `bus_gate` and the refusal of a board file on an unreachable bus
- on the seeded holdout of the unknown-board simulation (`scripts/eval/tune.ts --sets`, seed 20261018, ideal and calibrated scans), `bus_gate: false` leaves first-correct and in-shortlist where the default has them and does not raise wrong lists beyond the 95 % Wilson interval, and the baseline's data-present view changes no board
- `p4_needs_chip_i2c` stays true: false loses the Tab5's offer on its seven I2C parts in the simulation's Tab5 replay and turns one P4 board (elecrow_crowpanel_advanced_101_p4) from not offered to wrong in the baseline

## note

Measured 2026-10-18 on lumilang-fleet-api 8fa469b with lumilang-tools 883187a plus `bus_gate`. Ideal scans, holdout (90 boards, 153 scans): first 0, shortlist 0,
wrong 64 of 153 with the default and with `bus_gate: false`; tuning wrong 63 and 63. Calibrated scans, holdout (180 scans): first 0, shortlist 0, wrong 78 with the
default and 76 with `bus_gate: false` (95 % Wilson 36.3 to 50.6 and 35.2 to 49.5); tuning 89 and 86. Baseline (358 unknown boards): no board changes with
`bus_gate: false`; with `p4_needs_chip_i2c: false` one board goes from not offered to wrong and the Tab5 replay loses its first offer. First-correct is 0 on
both holdouts, so the simulation cannot show a fall there: the result is "no cost seen", not a gain. The default stays on; turning it off in production is the owner's decision.
