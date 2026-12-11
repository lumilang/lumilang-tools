# SRV-81 — Pins every ESP32-S3 loads credit no board, and a board file's pins count as agreeing only with at least three credited pins

## need

A ranker that credits any loaded pin offers whichever small board file claims the most common pins; the owner's round CrowPanel 1.28 was offered TRMNL on five loaded pins, three of them the S3's UART and strap lines.

## accepts

- a pin of the ESP32-S3 common set (19, 20, 38 to 48) adds no score and no agreement for any board, and a map with fewer than 3 credited pins scores 0 (lumilang-tools `test/rank.test.js`, `test/offer_order.test.js`, from the owner's record of session 5e298c86)
- the same rule runs in the Python twin and is held by the shared vectors (`python3 python/test_board_fingerprint.py`)
- replay over every saved session (`tools/tidtally.py replay`): labelled truth first in 2 of 6 before and after, TRMNL and nm-epd-420 first in 0 of 10 sessions; a 10000-draw shuffle of the record puts TRMNL first in 0.09% against 42.9%

## note

Measured on the host only; the common set comes from the saved S3 records (hypothesis: what holds pins 38 to 48 high is unknown).
