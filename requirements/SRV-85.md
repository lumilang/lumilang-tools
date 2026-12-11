# SRV-85 — The owner's shape, technology, touch and size answers remove a board whose file contradicts them, and none is removed when that would leave no board

## need

A rectangular e-paper unit was offered a round TFT board after the owner had answered shape, technology and size: the answers only reordered a shortlist that never looked at them, so a board the owner had already contradicted stayed on offer; the same board stayed open, and its pins were offered for drive consent, after a later scan or answer contradicted it.

## accepts

- `ownerContradicts` removes a board on a fact its file states: round against a non-round shape answer or the reverse (rect and square stand together), e-paper against not e-paper, touch yes against no, a typed size more than 10% off the file's inches, a size bucket 0.2 in outside it (lumilang-tools `test/ask.test.js`, `vectors/ask_effects.json`)
- a fact the file does not state, an answer of dont_know and a resolution answer never remove a board
- when the removals would leave no board none is removed, the answers weigh the order as before and the answer ledger row says `fallback` (lumilang-fleet-api `test/boards.test.ts`)
- a scan or answer that contradicts the open candidate, sent with `stay`, ends it with a server attempt (`reverted`, reason `ruled_out` or `owner_answers`) in that request and the next consistent candidate is offered; when the answers would remove every untried board too, the open one stays, and the heuristic reads such an attempt as showing nothing (lumilang-fleet-api `test/candidates-contradicted.test.ts`)
- each rule removed or loosened fails a test; replay of the saved sessions keeps the labelled board first in 3 of 3 sessions that carry answers, with the hazard that one wrong typed size (4.3 for a 1.28 board) removes the true board unless every board is removed

## note

DEC-176 (owner decision 2026-10-17) supersedes DEC-160 on shape, size and touch; the e-paper answer was already final.
