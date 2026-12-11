# SRV-91 — The ranker does not read external pull-ups on a board's declared I2C pins, because the unknown-board simulation shows no gain from them

## need

An I2C bus is wired with external pull-ups, so the probe's pin inventory shows a board's declared bus pins as pulled up (`H`) and the pins of a bus it lacks as free (`F`). Read as evidence about a declared bus it needs no bus scan and touches no further net. It earns a place only by identifying boards the ranker misses without offering more wrong ones. It does not (see the note), so the ranker stays as it is.

## accepts

- the rule was fixed before the first run: on the unknown-board view of the detection simulation (SRV-87, setup-line boards, own boards out of every average) the pooled first-correct or shortlist share must rise by more than the width of its 95 % Wilson interval, in the calibrated arm and in the calibrated arm without I2C scans
- and in no arm (ideal, calibrated, calibrated without scans) may the wrong-list share rise or the first-correct share fall; own boards and the real Tab5 inventory are reported apart and judge nothing
- the evidence classes tried: `F` on a declared SDA or SCL against, `H` on both weakly for, every other state, an unlisted pin and a file declaring no bus nothing
- `rank.js` and `board_rank.py` read no pin state of a declared I2C pin as evidence for or against a board (the pull-up code was not merged)
- the simulation's figures with and without each variant are in the note and in the pull request of this entry

## note

Tried 2026-10-17, host tier, one seeded run (ideal scan; calibrated scan with 5 draws per board; each without I2C scans too), 77 setup-line boards. First correct 2.6 % (0.7 to 9.0) and shortlist 3.9 % (1.3 to 10.8) did not move in the ideal arm under all seven variants; calibrated, both stay 0.0 %. Best rise: one board in the shortlist without scans (1.3 %, interval 0.2 to 7.0). A hard rule on `F` turns wrong lists into none (ideal 31.2 to 19.5 %, calibrated 25.7 to 24.7 %, not offered 64.9 to 76.6 %). Counting `H` pairs as weak I2C agreement raises wrong lists without scans (19.0 to 24.7 %); the real Tab5 inventory then ranks the Tab5 first with no bus scan when its row is present, and no board is found when it is left out. In the unknown-board view a board's own row is gone, so the pull-ups can only demote other boards; using the catalogue entry's own line would let a board support itself. Reopen if wrong lists, not recognition, become the goal.
