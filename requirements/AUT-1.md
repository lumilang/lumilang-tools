# AUT-1 — The LumiLang Claude plugin starts offline from a checkout and lets the AI check a LumiLang document

## need

A person writing LumiLang documents with Claude Code needs the AI to see what the
panel would refuse before anything is sent. The plugin (lumilang-claude-plugin,
a private repository until the licence decision) must work from a plain checkout
with no install step and no network, so the first session is not lost to setup.

## accepts

- A test starts the committed server bundle with no network, lists its tools and answers `check` on an example document, for text and for a scratchpad-relative path.
- The bundle is rebuilt from the pinned lumilang-tools by one command, and a test fails when the committed bundle differs.

## note

Withdrawn 2026-10-16: the plugin was not commissioned.
