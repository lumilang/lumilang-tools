# WEB-72 — A derived LumiLang interface prints a draft Home Assistant sidecar with placeholders only, so the draft binds nothing until a person fills it

## need

The Home Assistant integration reads `bindings`, `actions` and `state` from a `*.lumi.yaml` beside the document;
writing it by hand repeats what the interface already knows.

## accepts

- `lumilanginterface --sidecar` prints YAML in the integration's shape: `bindings` (state key to entity), `actions` (emit verb to a service sequence) and `state` (the defaults), each line commented with the key's label, range and unit
- every entity and service is a `{{...}}` placeholder; no real entity id is printed, and a test fails when one is
