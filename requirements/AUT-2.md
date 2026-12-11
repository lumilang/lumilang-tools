# AUT-2 — The LumiLang Claude plugin makes no outbound connection and holds no store, fleet, Home Assistant or enrolment code

## need

The plugin reads a person's project and runs beside their Claude session. Anything
that reaches out, or carries fleet or account code, turns a local editing aid into
something that must be trusted with their network and credentials.

## accepts

- A test scans the committed bundle and fails on an import of a network client or of a named private module.
- The only listener is on 127.0.0.1, checked by a test that reads the bound address.

## note

Withdrawn 2026-10-16: the plugin was not commissioned.
