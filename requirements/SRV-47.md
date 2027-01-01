# SRV-47 — The shortlist puts a board whose stated I2C touch part is confirmed first, then a board whose stated pair answered, then the boards whose chip and memory agree, and compares only memory a file can state

## need

A higher pin score put the wrong board of a family first, and memory declarations are unreliable: the bench 4.3-inch unit reads 4 MB flash while its corpus entry defaults to 16 MB, and 150 of 157 corpus maps carried no chip or flash, so the memory check never fired. A touch part confirmed on the pair a reference gives a candidate is the strongest cheap evidence. Memory is compared only where an entry can state it, and a size that boards ship in several is not compared, so a genuine unit is never ruled out by a default.

## accepts

- a stated touch part confirmed on its stated pair goes before a higher pin score and before pin-inventory files, for board files, corpus maps and references: an identity read naming its family before the bare address; another part there confirms and contradicts nothing (`vectors/rank_small.json` "a GT911 read by its id ...")
- a candidate whose stated pair answered, without its part, goes before one that leaves I2C unknown (same test, order stated, pair_only, file_silent, silent)
- each shortlist row carries `touch_confirmed` (0 to 2) for the service's trace (`vectors/rank.json`)
- a candidate whose touch part is confirmed on the pair a reference names goes before a higher pin score, and only then (`lumilang-tools` `packages/board-fingerprint/test/rank.test.js` "a touch part confirmed on the pair a reference gives", "the 7-inch Elecrow's GT911 on 19/20")
- the order is: the board file the touch bus names (a bare 0x38 names none, SRV-46), agreeing aspects, score (less 2 points, one signal pin, per flash or PSRAM size that differs from the measured one: listed sizes are unreliable, so more pins still win; `test/rank.test.js` "a size that differs costs one pin"), a touch-bus reference naming it, then id, whatever the order of the corpus (`test/rank.test.js` "the shortlist order does not depend on the order of the corpus")
- candidates carry the chip and flash their corpus entry declares; a different chip rules the board out; a flash size that boards ship in several is not compared (`test/rank.test.js` "candidates carry the chip and flash their corpus entry declares")
- the bench's own 4.3-inch unit with 4 MB flash is still offered by its candidate (`test/rank.test.js` "the bench's own 4.3-inch Sunton unit")
- a board file without chip, flash or PSRAM is not penalised; PSRAM against none contradicts, a rounded size does not (`test/rank.test.js` "agreement/1: PSRAM against none", "a board file without chip, flash or PSRAM")
- a flash or PSRAM contradiction is a soft exclusion (SRV-48) unless the board file states `module_fixed`; the key does not exist yet (no test yet)
- a stated button, battery, SD, LED or power-enable GPIO (not BOOT, an expander pin or the map's own pins) read held high or analog agrees as `aux`: a tie-break after score, memory and I2C weight, never a contradiction, never counted in `agree`, `weak` or confidence; the explain names it when it decides (`lumilang-tools` `vectors/rank_small.json` "auxiliary pins", MR-51)
- agreement also compares USB vid:pid and the flash chip's manufacturer and device id, with the flash size corrected for the 4827S043C (4 MB): no such aspect yet (no test yet)

## note

Built and tested on host in lumilang-tools for the order and the memory rules; the last two lines are gaps. Unverified on glass. The module-class rule is proposed as MR-41 and needs the owner's yes: today a declared 16 MB against a measured 4 MB rules out all eight boards of the 7-inch family. DEC-133, 2026-10-15; DEC-173, 2026-10-16.
