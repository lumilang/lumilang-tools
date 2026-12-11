# FMT-10 — lumilangcheck and the language server load checks from a plugin on demand, and know nothing of what a plugin checks

## need

On 2026-10-07 the owner decided that LumiLang and Home Assistant should not overlap, and that lumilangcheck validates device-class usage through a plugin. A domain's rules (Home Assistant's first) belong
to that domain's package; lumilangcheck needs one generic hook to run them.

## accepts

- `lumilangcheck --plugin <module>` (repeatable, or the config file's `plugins`) loads a module at run time; lumilang-tools has no dependency on any plugin, and with none loaded every fixture's output is byte-identical to today's
- a plugin receives the document, the keys each component reads and writes and the verbs it emits (the extraction CLD-63 records), and an optional `--plugin-data` file lumilangcheck passes on unread; it returns findings
- a plugin's findings carry a stable kebab-case code under the plugin's prefix, `message`, `fix` and severity, and `test_messages.mjs` holds them to MESSAGES.md as it holds lumilangcheck's own; a fixture plugin breaking each rule fails it
- the language server shows a loaded plugin's findings and hints as it shows lumilangcheck's
- lumilang/, lumilang-tools and the FMT entries name no Home Assistant domain, device class, feature bit or service: a grep check over those trees is green

## note

Design: `~/research/ha-domain-contracts-2026-10-07.md`. The Home
Assistant plugin is HA-52's; the MCP server's matching hook is CLD-68.
