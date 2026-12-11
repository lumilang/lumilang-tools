# SRV-36 — The next configuration to try comes from one interface over catalogue, learned, heuristic and AI sources; AI is budgeted and blocks setup at most for the step call's timeout

## need

A board the catalogue does not name is set up by trial. What to try next follows from what was seen: inverted colours flip `invert`, swapped colours flip `bgr`, a mirrored touch sets the touch fields. Rules answer at once; a model may find what rules miss, but setup must not wait for it or spend without bound.

## accepts

- `POST /v1/setups/{id}/candidates` (Bearer: the session key) answers one candidate with its line, provenance and reason, whether more exist, and `ai: none | pending | ready`; a configuration already tried in the session is never offered again; at most 8 lines per session
- with no candidate the answer's `step` is a probe step (`scan`, `rail`, `lamp`, `draw`) or `none` with its reason, never an install; replaying real v3 records through the route sends every pin of a record's `pins` to the inventory
- every source implements one interface, the ranker merges and deduplicates by configuration id, and every candidate passes the validation of a stored configuration; the heuristic's rule table is the shared package's, with conformance vectors in both languages
- candidates are ranked by this route only (decided 2026-10-13): the probe's pin-map shortlist runs here, held to a recorded probe run's shortlist, held-low data lines excluding nothing, and without the API no client ranks; the page and Home Assistant say so and offer only boards built into the firmware
- every probe line, attempt and offered candidate (rank, score, source) is kept in the session's trace unless sharing is off, in which case observations sent with a request answer it and are not stored
- the reference corpus (`board-corpus.json`, vendored from `boards/reference`) predicts the touch bus's I2C pairs, the power enables the rail step tries (a level no source states is tried at both), the touch resets and an expander's pin order; a fact its sources disagree on is served as `disputed`, and each prediction cites its boards
- the AI source is bounded one-shot calls, never an agent: one request per call, one per candidates request, run beside it (`ai: pending`), blocking only for SRV-56's step wait; only with a probe fingerprint and never after a perfect match (SRV-38); `off` with its reason when `SETUP_AI=off` or no key is configured
- two call points: `evidence` once a session (fingerprint and measured summaries, at most 4 photos, listing, guess, the chip's catalogue cards; allowlisted web search and fetch, at most 5 uses) and `attempt` at most twice (display-transform edits only, never a pin)
- its input carries no address, account, instance or panel id and no free text beyond the listing and the guess; a hypothesis names a catalogue board or a cited page this call fetched with its quote, and a pin map without that citation is dropped; instructions inside photos or listings change nothing (a test)
- a hypothesis becomes a line only if it passes the stored-configuration validation and `lineFit` against the probe's measurements (display pins not reserved or taken; touch bus and backlight as measured)
- limits, configurable and enforced by the service: 3 calls a session, 4 photos a call, 5 web uses, a `max_tokens` cap, 60 s, a cost cap per session ($0.50) and per day, a daily call ceiling, a per-client limit, a cache; a refusal, error, timeout or schema failure degrades to the other sources and is counted per day
- every call and every skipped step with its reason is logged in its session (`test/setups-ai-record.test.ts`): model, prompt version, the request (photos by hash), each server-tool use, the response, tokens, cost, latency, outcome and proposal validation; a deleted photo leaves only hashes
- tests, with a fake client, cover a heuristic answer with the AI call pending, the budget, the cache, a refused AI line with a flash pin, an uncited pin map, a counted failure and the kill switch
- the vendored package carries the golden records (HW-34): each opens a session and its first candidates answer is a probe step or `none`/`not_found` with its reason; CI fails when the vendored fixtures differ from lumilang-tools' `main`; its maps and library are the board data bundle's output
- a candidate the probe cannot test (no map the lamp search can draw through, a line it refuses, a picture that failed) gets an `untested` step carrying the board, line and reason in `why`; `confirm` follows only the board-settings test's pictures
- a record field the vendored parser does not know is reported (one log line, one `note` in the trace naming the fields), never dropped silently; the maintainers' `GET /v1/maintain/setups/sources` counts sessions per probe build: host build, QEMU or board

## note

AI next step: SRV-56, SRV-57, SRV-60. Design: `research/setup-sessions-2026-10/DESIGN.md` §3 and §8. Inference only: no model is trained on the records (CLD-44, CLD-75). The processor is the Claude API (CLD-75, amended 2026-10-13); its key is the secret `lumilang-fleet-api-anthropic`. Status gap: learned lines read nothing until SRV-35's accepted sessions exist.
