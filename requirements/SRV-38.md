# SRV-38 — One setup session serves known and unknown boards: evidence is added to it, a perfect fingerprint match answers without a model, and without a fingerprint only text matching suggests a board

## need

A person setting up a board may know its name, have a shop listing, a photo, a probe fingerprint, or nothing. One session has to carry all of it, so the next candidate reads every piece of evidence, and a board whose fingerprint is already confirmed must not wait for or pay for a model.

## accepts

- `POST /v1/setups` opens a session without a board id: a claimed board, a fingerprint, answers and hints (text, URL) are each optional; the answer carries the session key and a delete-only token once, and a phone upload token
- `POST /v1/setups/{id}/evidence` (Bearer: the session key) adds a fingerprint (once), probe lines, a listing title, a product URL, a claimed board or photos, any number of times; `POST /v1/identify` sessions accept the same evidence
- `POST /v1/boards/{id}/setup` still answers one line, and records it in the session its Bearer names, else in a new session it returns
- perfect match: when the fingerprint is the same board as an accepted confirmed fingerprint by both decay and pin readings, and chip, flash size and PSRAM agree (`sameBoard`, `same-board/1`), its line is the candidate and no model is called; a test proves no AI call happens
- without a fingerprint no model is ever called (a test proves it); the claimed board and listing are matched as text against the catalogue and at most three cards come back as `suggestions`
- every candidate answer says why the AI source did or did not run (`ai_reason`)
- when the matcher decides `new` and every distance is 0.59 or more, the candidates answer offers none of the boards the matcher named, from any source part; an empty matcher list, one distance below 0.59 or an unknown one is not far (`lumilang-fleet-api/test/boards.test.ts`)
- other shortlisted boards and design matches are offered whatever the matcher decided: a real ESP32-C3 GC9A01 record the matcher called `new` with no candidates is offered esp32-2424s012 first (`lumilang-fleet-api/test/candidates-gc9a01.test.ts`)
- `not_recognised` is set only when the matcher is far, the shortlist ties more than 6 boards or ruling out empties it, and no catalogue board can be offered from the fingerprint; it stands beside any AI `finding` (SRV-72) (`lumilang-fleet-api/test/boards.test.ts`)
- when the probe's shortlist ties (no I2C evidence, scores within 2), the answer names the 2 to 6 tied boards as `ambiguous` with why and offers none of them from the shortlist; a leader by score margin or by I2C evidence is offered (`lumilang-fleet-api/test/boards.test.ts`)
- more than 6 tied boards answer `not_recognised` instead of `ambiguous` when nothing else is offered (no test yet)
- a board whose file contradicts the detected chip, flash, PSRAM, touch pins, touch pair or a map pin is never offered from any source and is listed in `ruled_out` with its id, the aspect and why (`lumilang-fleet-api/test/boards.test.ts`, `lumilang-tools` `packages/board-fingerprint/test/rank.test.js`)
- a board whose file is ruled out by flash or PSRAM still offers its pins: `rankLayouts()` (`layouts/1`) lists at most 8 corpus maps as layouts with `board: null`, eligible by chip, a bus the chip drives and no reserved pin, ordered by loaded-pin score and the owner's answers (lumilang-tools `packages/board-fingerprint/test/layouts.test.js`, `vectors/layouts.json`); the candidates answer offering them: no test yet
- every ranked candidate carries `agree` (aspects its file confirms) and `weak` (fewer than 2); when ruling out leaves no board, the matcher's boards are withdrawn too (`lumilang-fleet-api/test/boards.test.ts`)
- a matcher board the catalogue cannot offer is named in `dropped` with why, never lost silently, and a library id `corpus:<id>` is offered as the catalogue's `<id>` (`lumilang-fleet-api/test/candidates-corpus-id.test.ts`)
- the session id is the root: evidence, photos, candidates, attempts, AI calls and deletions carry it; sessions of the same unit share a board history (`sameBoard` unit, later the panel id); maintainers read a session's whole timeline and its board's other sessions

## note

Design: `research/setup-sessions-2026-10/DESIGN.md` section 8. The glass test (board-settings test) decides in every path.

Proved on host only, none on glass. DIFFERENT_BOARD, TIE_MARGIN and TIE_LIMIT are unverified constants read from the matcher registry (SRV-51); 0.59 is the closest pair of three boards, not a rate. The I2C evidence is SRV-46, the order SRV-47, the exclusion ledger SRV-48. A proposed board's declared parameters must agree with the detection (DEC-133). The 7-inch Elecrow is offered the 4.3-inch board from the shortlist whatever the matcher decides.
