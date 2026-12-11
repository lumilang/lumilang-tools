# AUT-6 — The LumiLang plugin serves a loopback HTTP API over the scratchpad that only a caller with the run's token can use

## need

The browser editor reaches the scratchpad over HTTP, and any web page on the user's
machine can reach localhost too. The API therefore answers only a caller holding the
random token printed for that run, from an allowed host and origin, and its contract
is written down so the editor can be built against it.

## accepts

- Tests list, read, write, delete and upload files, read history and receive a change event through the API, each answered 401 or 403 without the token, with a foreign Host or with a foreign Origin on a write.
- The contract (routes, codes, conflict body) is in the plugin's API.md and a test checks that every route it documents answers.

## note

Withdrawn 2026-10-16: the plugin was not commissioned.
