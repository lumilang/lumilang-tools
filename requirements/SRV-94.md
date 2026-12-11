# SRV-94 — The ranker's maps are not rebuilt to carry only the source-stated I2C parts of the reference corpus, because the unknown-board holdout shows no gain from it

## need

The ranker reads I2C evidence from its maps. The build already copies the reference corpus's I2C parts onto them, but most of the addresses it copies are a datasheet's list of possible addresses, not an address a source states for the board. Carrying only the parts a source states, each with the source of its address, would remove those guesses; it earns a change to the ranker only by recognising boards the ranker misses without offering more wrong lists. It does not (see the note), so the ranker stays as it is.

## accepts

- the rule was fixed before the run: on the HOLDOUT half (SRV-93, seed 20261018, twin groups whole, own boards in neither half), with the neutral parameters and with the best I2C settings found on TUNING, first-correct or shortlist hits must rise beyond the Wilson interval of the shipped corpus's share, the wrong-list count must not rise, and the no-leak canary stays green
- a carried address has a per-datum source from the harvest data and nothing is guessed: a part without an address, or whose address is a datasheet's list of possible addresses, is not carried
- `corpus.json` and `rank.js` are as before: the maps keep the parts the build copies, and the rarity of an address counts the board files only

## note

Measured 2026-10-18, host tier, synthetic scans from declared facts (153 holdout cases of 90 boards), lumilang-fleet-api main 8fa469b. The brief's premise was half true: the 7 board files carry parts for 6 of them, but the 191 maps already carry 105 parts on 48 maps; of the 82 on the 39 non-file maps with a reference row, 27 are stated by a source and 55 are datasheet address lists. The reference corpus declares an I2C pair for 208 boards, lists devices for 123 and states an address (pair and address, no datasheet list) for 60 boards, 67 parts, 53 with a provenance line of their own field; 29 maps match a stated part by id.
Four arms answered the same cases: shipped maps, stated parts (31 parts on 29 maps), stated parts with a provenance line of their own field (24 on 24), no parts on those maps. Neutral parameters: 0 first and 0 in shortlist of 153 in every arm (upper Wilson bound 2.4 %), 64 wrong, 89 not offered. Best settings found on TUNING in every arm: `dense_match_min` 0, 58 wrong, 95 not offered, 0 hits, and the Tab5 offered on a dense bus with no list (SRV-90 forbids it). The candidate list differs between shipped and stated parts in 6 of 576 scans, an order inside the Sunton family, never an outcome. Reach, not weights, is the cap: a hit needs a map that shares the board's display wiring, and I2C evidence only orders the maps already listed.
Reopen if the data gains boards with twins, or if a sourced address is wanted in `corpus.json` for its own sake (it removes 55 addresses no source states and moves no outcome).
