# @lumilang/check

Refuses a LumiLang document the panel would refuse or draw wrong, before it is sent.

```sh
lumilangcheck doc.lumi.json [--manifest device.json] [--state state.json] [--still]   # exit 0 accepted, 1 refused, 2 usage
```

```js
import { check, line } from "@lumilang/check";
for (const f of check(doc, { manifest, state })) console.log(f.severity, f.rule, line(f));
```

`check()` returns findings: `severity` (error, warning, info), `rule`, `message`, and where it is - `path` and `property`, `token` inside an `expr`, or `style` / `state`.

- `./lumiexpr` the expression grammar and which names an expression may read where; `./lumilangwalk` the document walk; `./lumilangnames` the words grouped by role; `./schemacheck` schema lookups (`describe`, `propertiesAt`).
- `./data` the parsed schema, motion and route models; `./lumilang.schema.json`, `./names.json`, `./motion.json`, `./route.json` the files.
