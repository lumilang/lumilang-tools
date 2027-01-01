# SRV-79 — A reference-corpus board with a complete display map and wiring no candidate has is an unverified weak candidate the probe can drive

## need

Boards the reference corpus knows completely, among them the Elecrow CrowPanel family, could not be offered because the probe corpus held only hand-curated maps.

## accepts

- `build_corpus.py --boards` adds each reference board of a known ESP32 chip whose controller is named and whose bus pins are stated, and whose wiring no candidate has, as a candidate flagged `unverified` (18 added, corpus 159 to 177); boards sharing a candidate's wiring are offered through it (lumilang-tools `test/reference_maps.test.js`, `python/test_board_fingerprint.py`)
- an unverified candidate is weak whatever else agrees, so a verified map stays ahead (MR-54)
- boards with one wiring and different screens (controller or size) are all offered: the picture and the size tell them apart, the wiring cannot
- the owner's CrowPanel 1.28 record ranks it fourth and weak where it was not offered; no saved session loses its first place

## note

No candidate was driven on glass; unverified means exactly that.
