# @lumilang/ha-catalog

Home Assistant's entity domains as data, for the entity binding picker, lumilangcheck's store gate and the MCP guide. `ha-catalog.json` is generated from HA core's own source at the version our HA runs (`ha_version`, with the sdist's URL and sha256 in `source`); nothing in it is typed by hand except the safety policy.

```sh
uv run packages/ha-catalog/extract.py --version live   # the cluster's HA version (kubectl); or --version 2026.10.1
uv run packages/ha-catalog/extract.py                  # regenerate the version already in ha-catalog.json
git diff packages/ha-catalog/ha-catalog.json            # keys sorted, one value per line: the diff is the HA change
```

`uv` supplies Python 3.14 (HA's source uses its syntax) and PyYAML; HA is never imported. The sdist is read with `ast` and `yaml`.

Per domain (`domains.<d>`; every `EntityPlatforms` member plus helper domains such as `script` and `input_boolean`):

| key | from |
|---|---|
| `states` | the `<D>State`/`<D>Activity`/`HVACMode` enum; else `kind: timestamp` (state returns an isoformat); else `strings.json`; else `kind: free` |
| `device_classes` | `<D>DeviceClass` (checked against `generated/device_classes.json`), with `name`, `safety`, and for sensor/number `units`, `numeric`, `state_classes` |
| `features.flags` | the `<D>EntityFeature` IntFlag: name to bit |
| `attributes` | `*StateAttribute`/`*CapabilityAttribute` enums and `state_attributes()`: `type` from the entity property, `when_features` from the `if` around it, `min`/`max` with `range_from` (`schema`: a `vol.Range` HA enforces; `selector`: the UI's bounds) |
| `services` | `services.yaml` (fields, selectors, `supported_features` filters, names from `strings.json`) merged with `async_register_entity_service`: `requires_features` (any listed set, every bit in it) and the field's `schema` |
| `safety` | the `SAFETY` table in `extract.py` (display-fleet#989): `always`, `device_class` or `conditional` |

`gaps` lists what the AST did not resolve (attribute types set from config, domains with no enumerable state, services.yaml and schema disagreeing on `required`); they are reported, never patched. `index.js` exports `catalog`, `serviceAllowed(domain, service, supportedFeatures)` and `isSafety(domain, deviceClass)`.
