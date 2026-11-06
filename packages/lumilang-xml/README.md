# @lumilang/xml

LumiLang's XML form, defined in `SPEC.md` beside this file: the same document as LumiLang JSON, written as elements.

```js
import { xmlToJson, jsonToXml, XmlError } from "@lumilang/xml";
const conv = xmlToJson(text);   // { json, text, map, jsonMap }; throws XmlError at an offset
const xml = jsonToXml(doc);
```

- `toJsonOffset(conv, off)` / `toXmlOffset(conv, off)` map an offset between the two forms; `mapDiagnostics(conv, diagnostics)` moves JSON-ranged diagnostics onto the XML.
- `parseXml(text)` the element tree and every error, earliest first; `printJson(v)` JSON text with its source map.

A value is a string with its expressions in braces (FMT-29); an attribute holds it as written (`text="Temp {fixed(temp, 1)} °C"`, `hidden="{a == b}"`). `{` opens an object only as `{name=value …}` (`{$=level min=0 max=10}`); there is no `{key}` or `{= e}` spelling.
