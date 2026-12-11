# WEB-71 — A LumiLang document's interface is derived, key by key, so a person or an AI can bind it to Home Assistant without reading the document

## need

Reusing a store design in Home Assistant means binding its state keys to entities. The keys are scattered through
the document and, with components, only exist once instances are written out. A tool states them.

## accepts

- `lumilanginterface <doc.lumi.json> [state.json]` prints JSON listing every state key of the instance-expanded document once
- each key has `key`, `role`, `type`, `range`, `unit`, `default`, `label`, `emit` and `instances`; a fact the document does not state is `unknown`
- `role` is `write` when a drag `set`, a control or an `on` `set` writes the key, `read` when only text, a binding, an expression or a meter reads it
- `range` comes from a drag, `unit` from a unit label beside the value, `default` from the state file, `emit` is the verb a release or tap reports
- a component used several times yields per-instance keys (`ch1.fader.v`, `ch2.fader.v`, `master.v`); a key written in two places is listed once with every writer
- a name an expression derives (a shapes group's value) is listed under `derived` with the keys it depends on, never as a key
- the output for lumilang/examples/audio_mixer holds exactly its 14 state keys, and `test_interface.mjs` fails when a rule is broken: a dropped drag range, an unexpanded instance, a derived name reported as a key

## note

Placed in lumilangcheck, which owns the expansion and the expression reader.
