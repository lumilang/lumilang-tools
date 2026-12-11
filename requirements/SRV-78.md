# SRV-78 — A board file leads the offer ahead of corpus maps only when its pins agree, and a silent board file is still not ruled out

## need

Promoting every small board file ahead of the corpus made a hand-written file first whatever its score; a file whose pins do not agree has no better claim than a corpus map.

## accepts

- a board file is promoted ahead of corpus maps only when every pin it claims reads wired and at least 3 credited pins agree; other files rank by score with the corpus (lumilang-tools `test/rank.test.js`, MR-53)
- a file with no measured pin is not ruled out and auxiliary pins and buttons stay a late tie-break (DEC-173, DEC-171)
- removing the agreement condition fails `test/offer_order.test.js`
