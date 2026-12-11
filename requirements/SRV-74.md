# SRV-74 — The server judges the touch evidence a probe or panel reports, and no verdict a client states stands in for it

## need

The probe called a tap a hit by its own quadrant rule and the server believed the word passed, so a script that sent four plausible lines was a verified touch screen. Success must rest on what the server can check: where, when and how long the glass was touched.

## accepts

- a pure function judges a touch/1 record (a nonce, the marks drawn, tuples of shown, down, up, raw and mapped position, pressure and mark id) to pass, fail or unclear, with machine reasons, flags and features; the same code serves ingestion and replay
- a mark is hit inside the target box grown by a margin, near in the right quadrant only, miss or none; a miss pattern explained by one swap or mirror gives the reason transform:mirror_x (or its kin) and a fail, not an unclear
- a synthetic perfect tap, a constant-timing set, identical points on three taps, taps faster than a finger can travel, a replayed nonce, a clock that runs backwards or disagrees with the page's and a set longer than the server's own clock allows are flagged and never pass; a flagged set is unclear
- pass means every mark hit and no flag; a legacy line without a version, an unknown version and near marks only are unclear, the session stays an unverified setup and carries no weight
- evidence is accepted once per session and nonce and only for the step issued; with sharing off the server still judges and keeps only verdict, reasons and features, never the tuples
- a recorded human set passes, and each flag and the mirror case fail one vector (the board-fingerprint vectors and lumilang-fleet-api tests); the thresholds are starting values, tuned on replayed DEV sessions

## note

The owner decided on 2026-10-16 that the page submits what was touched, where and when, and the server decides success. Thresholds are starting values. Unverified on glass; the cheap spatial replay of saved sessions comes first.
