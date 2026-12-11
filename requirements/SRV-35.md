# SRV-35 — A setup session keeps the fingerprint, every configuration tried with its outcome, failed or kept, and typed observations of each attempt

## need

Decided 2026-10-13: the board fingerprint, failed and successful configurations and the observations made during each attempt are what is recorded. A failed attempt with observations tells which fields to change next, so it is kept as fully as a success.

## accepts

- `POST /v1/screen-reports` with `schema: "screen/2"` takes a batch of attempt, test, observations and decision, each with its own client id, idempotent per id; `screen/1` keeps working
- an attempt names its configuration (content-addressed: sha256 of the normalised line), the configuration it replaced, its change kind, source, image and verdict, kept or reverted with its reason, and is stored whether kept or not
- a configuration carries its provenance (`catalogue` with upstream URL, `heuristic` with rule ids, `ai` with model and prompt version, `user`, `maintainer`, `learned`) and is validated before it is stored
- observations are `obs/1` values from the shared package's vocabulary (`user`, `measured`, `derived`), an unknown kind refused; free text only from a person, at most 200 characters, one per attempt
- a session's records hold no MAC, client address, HA instance id, Wi-Fi or account; a later change is linked by the panel id (HW-75), never by a MAC
- rows are kept without expiry (SRV-43); aggregates keep counts without ids
- not built: an attempt may name its input `link`, reported by a panel whose trial the broker connection confirmed (HW-188); a `link` attempt is never evidence that a configuration works on glass, and an attempt with `link` and `touch` counts for the touch alone
- the shared package's twins (setup.js and python/board_setup.py) load every key of panel_setup.c's FIELDS table with its kind, list length and words from `setup_fields.json` (HW-149), so no line the panel stores is refused as unknown; vectors/setup_line.json holds lines with `expio` at seven pins, `expup`, `exhold`, `sdio`, `dsicopy`, `batt` and `rotby=ppa`
- tests: a reverted attempt with observations stored as fully as a kept one, a repeated id storing nothing, an unknown observation refused, a body carrying a MAC leaving none in any table, every row found with the clock moved 10 years on

## note

Design: `research/setup-sessions-2026-10/DESIGN.md` §2. Extends SRV-33's route; the vocabulary and evidence schema live in the `board-fingerprint` package with conformance vectors.
