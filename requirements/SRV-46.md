# SRV-46 — A shared I2C address counts as evidence by address with a rarity weight, and a board is contradicted only by what its file states: a full device list, another touch pair or a part an identity read denies

## need

The probe sees which addresses answer on a pair and seldom which part. 0x38 is a touch controller on some boards and an expander or a humidity sensor on others; 0x18 is a codec. Taking any answer on the touch pair as a touch part ruled out an e-paper board that declares a sensor there, and taking a shared address as proof offered the wrong board. An answered address is evidence whose weight is its rarity among the boards that declare devices. It contradicts a board file only when the file states that it lists every part, or when an identity read there names a part of another class.

## accepts

- every answered address is classed by one table, `i2c_parts.json`, as `touch`, `peripheral`, `ambiguous` (parts of both classes share it until an identity read names one) or `unknown` (no row); both languages read that file (`lumilang-tools` `packages/board-fingerprint/test/rank.test.js` "classifyAnswer", `vectors/i2c_class.json`)
- an address answered on a pair the file declares agrees, whatever its class; its weight is its rarity 1 to 3 across the boards that declare I2C devices, and it breaks ties after score, so it never outweighs a pin (`test/rank.test.js` "an address answered on a declared pair weighs by its rarity", `vectors/i2c_address.json`)
- an address answered on a pair the file does not declare contradicts only a file marked `i2c_complete: true` (default unknown; `build_corpus.py --boards` copies it); for any other file it is unknown (same test)
- a declared part whose class an identity read on that pair denies contradicts the file; a codec or an unresolved 0x38 on the pair the file declares them on agrees (`test/rank.test.js` "agreement/1: a codec and an unresolved 0x38")
- a peripheral or unresolved answer on a pair the file does not declare is never a touch part and never rules the file out (`test/rank.test.js` "peripherals and an unresolved 0x38 ... are unknown"); 0x38 reading the FocalTech id is a touch part
- 0x38 with no identity is `ambiguous` (a FocalTech touch part, an AHT20 or an expander) and 0x38 named by the CH422G identity is a peripheral; an address no part uses is `unknown` (`vectors/i2c_class.json`)
- a touch part answering where the file states no touch pair is unknown; a stated other touch pair, or a stated pair scanned clean after power and reset, contradicts (`test/rank.test.js` "an I2C pair with a device on it selects the maps that state it")
- any device answering on a pair the file states (touch, or an `i2c` device: expander PCA9557 0x18 or TCA9554 0x20, RTC, codec) makes I2C agree; a file silent on I2C stays unknown (`vectors/rank_small.json` "an expander at 0x18 ...")
- a touch pin the record reserves (USB-JTAG 19/20) contradicts a file that puts touch there, since the record lists every GPIO of its chip (kept unchanged; no new test)
- the touch bus is chosen from all scans, never by arrival: a pair with an address only a touch part uses, or an identity naming one, before one with only 0x38, then `i2cscan`, stage 2, record, then the lower pair; 1200 shuffles of the scan records over the library samples change nothing (lumilang-tools `test/touch_bus.test.js`)
- a bare 0x38 names no board file and removes no map: the ranker, a setup line's fit and the agreement all judge the touch pair by the same classified answer, and the board it fits stays a candidate (same file, "a bare 0x38 alone")
- every map the touch bus removes is in `ruled_out` as `i2c` from the board file that names the pair, so no board leaves both the list and `ruled_out` (same file, "every map the touch bus removes")
- of several scans of one pair the one with the most evidence stays (ok, then more addresses, then more rail tests tried), so a later failed re-scan erases no answer (same file, "a later failed scan")
- the JavaScript and Python implementations give identical results on every vector (`test/vectors.test.js`, `python/test_board_fingerprint.py`)

## note

Built and tested on host in lumilang-tools; unverified on glass, no real board has answered a shared address through this path. The `@req` markers follow in the code change, then this entry is done. Decided 2026-10-15 (DEC-133: unknown is not a contradiction). Reopen if a board file that lists every part cannot say so. Amended 2026-10-16 (DEC-173): silence on I2C is unknown, a stated pair and part select; lumilang-tools#175, host-tested only. Amended 2026-10-19: the touch-bus rule above, from the ranker review's finding 2 (a bare 0x38 scanned first removed the true board from the list and from `ruled_out`); host and simulation only, nothing on glass. Two touch parts answering on two pairs still pick the lower pair, and the other board is ruled out by name.
