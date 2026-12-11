# AUT-5 — The LumiLang scratchpad is one plain directory under the project that the AI lists, reads and writes and a watcher reports

## need

The AI and the user must work on the same documents. One directory resolved from
where Claude was started, readable by ordinary tools and limited to that tree,
is the whole storage layer, so nothing else needs to be kept in step.

## accepts

- The scratchpad is `.lumilang/scratchpad/` under the working directory the server starts in, and tools list, read and write only paths inside it.
- A change made outside the server is reported on the change stream within 1 s by a test.

## note

Withdrawn 2026-10-16: the plugin was not commissioned.
