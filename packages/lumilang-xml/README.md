# @lumilang/xml

LumiLang's XML form: the same design as the JSON, written as elements. This package reads and writes it, converts to and from LumiLang JSON with
a source map, and moves a diagnostic from a JSON position to the XML position. The language server uses it to check `.lumi.xml` files.
The format is written down in [SPEC.md](./SPEC.md) (it is in the package).

```sh
npm install @lumilang/xml        # Node 18.19 or newer
```

```js
import { xmlToJson, jsonToXml, XmlError } from "@lumilang/xml";

const xml = jsonToXml({ lumilang: 1, id: "hello", root: { type: "label", text: "Hello" } });
// <lumilang version="1" id="hello">
//   <label>Hello</label>
// </lumilang>

const conv = xmlToJson(xml);     // { json, text, map, jsonMap }; throws XmlError at an offset when the XML is wrong
conv.json.root.text;             // "Hello"
```

- `toJsonOffset(conv, off)` and `toXmlOffset(conv, off)` map a text offset between the two forms; `mapDiagnostics(conv, diagnostics)` moves JSON-ranged diagnostics onto the XML.
- `parseXml(text)` the element tree and every error, earliest first; `printJson(v)` JSON text with its source map.
- A value is a string with its expressions in braces: `text="Temp {fixed(temp, 1)} °C"`, `hidden="{a == b}"`.

Command: `lumilang-roundtrip PATH...` takes every `.lumi.json` under the paths through XML and back and reports any that does not come back the same
(exit 0 all, 1 some did not, 2 usage). `lumilang-roundtrip --version`.

To check or format an XML design, use `lumilang-lsp --check file.lumi.xml` (`@lumilang/lsp`) and `lumilang-format file.lumi.xml` (`@lumilang/format`).

AGPL-3.0-only; the licence text is in `LICENSE`. Released at the same version as `@lumilang/check`, `@lumilang/format` and `@lumilang/lsp`.
