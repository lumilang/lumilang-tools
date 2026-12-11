# AUT-4 — The user and the AI edit one LumiLang scratchpad and neither overwrites the other unseen

## need

The AI writes the scratchpad with its own file tools while the user edits the same
file in a browser, and a lock cannot bind the AI's writes. Last write wins, but the
loser must be told and its text kept, or an hour of someone's edit vanishes silently.

## accepts

- A two-writer test shows a save with a stale version is refused with a conflict state naming who changed the file and when, and the replaced text is kept in history.
- History keeps the last 20 versions of a file, each up to 1 MiB, and the API lists and returns them.

## note

Withdrawn 2026-10-16: the plugin was not commissioned.
