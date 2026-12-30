# LumiLang XML

An HTML-like spelling of a LumiLang document (`lumilang/SPEC.md`). `lumilangxml.js`
converts it to LumiLang JSON and back without loss; only the spelling differs,
and what a document may contain is still LumiLang's.

## Example

The same document in both forms:

```json
{
  "lumilang": 1,
  "id": "blinds",
  "classes": {
    "card": { "background-color": "surface-2", "border-radius": "1.5mm", "padding": "1mm" },
    "lit": { "background-color": "accent" }
  },
  "root": {
    "type": "col",
    "class": ["card", "{drive == 1 ? 'lit' : ''}"],
    "children": [
      { "type": "label", "id": "title", "text": "Blinds" },
      { "type": "label", "text": "{temp_txt}" },
      { "type": "repeat", "count": 3,
        "binding": { "value": { "$": "levels", "ease": "follow" } },
        "children": [ { "type": "box", "height": "{value * 2}" } ] },
      { "type": "line", "points": [[0, 20], [50, 80], { "x": 100, "y": "{lvl}" }] },
      { "type": "button", "id": "up", "text": "Up", "style": { "border-radius": "2mm" },
        "on": { "tap": "blind.up" } }
    ]
  }
}
```

```xml
<lumilang version="1" id="blinds">
  <classes>
    <class name="card" background-color="surface-2" border-radius="1.5mm" padding="1mm"/>
    <class name="lit" background-color="accent"/>
  </classes>
  <col class="card {drive == 1 ? 'lit' : ''}">
    <label id="title">Blinds</label>
    <label>{temp_txt}</label>
    <repeat count="3" binding.value="{$=levels ease=follow}">
      <box height="{value * 2}"/>
    </repeat>
    <line>
      <points>0,20 50,80</points>
      <point x="100" y="{lvl}"/>
    </line>
    <button id="up" style="border-radius: 2mm" on.tap="blind.up">Up</button>
  </col>
</lumilang>
```

## Elements

- `<lumilang version="1" id="…">` is the document. `version` is the `lumilang`
  key; without it there is no `lumilang` key, which lumilangcheck refuses. Any
  other attribute is another top-level key (`still="true"`).
- `<classes>` holds one `<class name="…">` per class; its other attributes
  are the class.
- `<components>` holds one `<component name="…">` per component (`lumilang/SPEC.md`
  §6, Components); its other attributes are the component's keys
  (`params.label="null" params.max="100"`), an optional first `<classes>` (as
  above) its own `classes`, then its one child element its `root`.
  An instance is an element named by the component, `<channel_strip id="ch1"
  label="CH 1"/>`, and a parameter's value in a body is `{param=label}`.
- `<layer>` is one entry of `layers`; its one child element is its `root`.
- Any other child of `<lumilang>` is `root`. A node is an element named by its
  `type`; its child elements are its `children`, in order.
- A `<label>`'s or `<button>`'s text content is its `text`, verbatim, entities and CDATA
  decoded; whitespace-only text between elements is ignored.
- A `<line>`'s or `<polygon>`'s `points` are its child elements, in order,
  in three forms that mix freely:
  - `<point x="…" y="…"/>` or `<point radius="…" angle="…"/>`: one point, its
    attributes the position's keys; a value may be a number or a value string
    (`y="{50 + 25 * progress}"`).
  - `<points>0,100 0,40 100,{lvl}</points>`: points as SVG writes them, `x,y`
    pairs split by whitespace outside braces, each coordinate a number or one
    `{…}` value string (`{max(0, k)},{50 + r}`); `kind="polar"` makes each pair
    `radius,angle`.
  - `<repeat count="16" period="2000"><point x="{i * 100 / 15}" y="…"/></repeat>`:
    `{"repeat": {…}}`, `count` points with `i`, `total` and `progress`.
  A `points` attribute on a shape is refused.

## Attributes

- An attribute is a property: `width="fill"`.
- `style` on a node element is its inline style (`lumilang/SPEC.md` §5), written
  as declarations: `style="background-color: surface-3; border-radius: 2mm; when.wide.height: 9mm"`.
  Each `name: value` is one key of the `style` object, the name dotted as an
  attribute's is, kebab-case as the key is written, and the value in the syntax below; a `;` inside quotes,
  braces or brackets does not end one. A `style` value that opens with `{`,
  `[` or `'`, or holds no `:`, is an ordinary attribute value instead.
- A dotted name is a path into an object: `on.tap.emit="blind.up"` is
  `"on": {"tap": {"emit": "blind.up"}}`, and `binding.value`, `when.wide.height`,
  `route.from` and a drag's `drag.x.set="vol" drag.x.max="100"` read the same way.

## Values

A value in LumiLang JSON is a string with its expressions in braces (`lumilang/SPEC.md`, FMT-29: `"Temp {fixed(temp, 1)} °C"`,
`"{level > 5 ? 'lit' : 'dim'}"`). An attribute holds it as it is written; XML adds no syntax of its own for it.
An attribute value is plain unless it starts with `{`, `[` or `'`:

- Plain: a JSON number, `true`, `false` or `null` is that literal; anything
  else is the string as written (`text="Hello world"`, `text="Temp {temp} °C"`).
- `'…'` is a string, `''` a quote in it: `text="'42'"` is the string "42".
- `{` opens an object when it is followed by `name=value` (or `}`): `{$=setpoint min=5 max=30}`,
  `{expr='level * 2' ease=follow}`, `{v={$=levels ease=follow}}`, `{from=solar.s to=house.n}`, `{param=label}`,
  `{}`. These are the objects LumiLang JSON still holds: a key a control writes (`$`), a range or an ease, a
  component's parameter, and any other object a dotted attribute does not spell. Values follow `=`: a plain word,
  a quoted text, a list, an object, or a `{…}` value string.
- Any other value that starts with `{` is a value string, kept as written to its end: `text="{temp}"`,
  `hidden="{a == b}"`, `class="{on ? 'lit' : 'dim'}"`. It is not converted into anything; one that does not compile
  is lumilangcheck's to refuse (`{= a + b}` and `{temp min=5}` are strings it refuses, not spellings).
- `[a b c]` is a list. Inside brackets `x,y` is the pair `[x, y]`: `[0,100 50,0]`.
- Inside brackets and objects an unquoted word is read as a plain value; a string holding a space or one
  of `{}[]'=;` is quoted, except a `{…}` value string, which is written as it is.
- `class` is a space-separated run of those values: `class="card"` is `"card"`,
  `class="card {on ? 'lit' : ''}"` a two-entry list (a space inside a brace does not split), `class="[card]"` a
  one-entry list.

A `{…}` group ends at its matching `}`: a quoted text inside a value string is a template of its own (`\` makes the
next character literal, a `{` in it opens an expression), an object's quotes are XML's.

Why braces: a value string is the one thing an attribute holds that is not a literal, and `{…}` marks one in JSX, Vue
and Svelte templates, so it reads as "from state" to anyone who has written a template; no LumiLang literal starts
with `{`, so ordinary values need no escaping.

## Canonical form

`jsonToXml` writes two-space indentation and each element's attributes on
one line, in the JSON's key order. A node's `style` object becomes one
`style` attribute of declarations, `; `-separated; any other object without
`$` or `expr` becomes dotted attributes; a label's or button's text becomes content
unless it is empty or starts or ends with whitespace. A shape's `points`
become elements: each run of `[x, y]` pairs (numbers or value strings) one
`<points>`, of number `{radius, angle}` pairs one `<points kind="polar">`, a
generated run a `<repeat>`, anything else a `<point>`; only an `[x, y]` whose
coordinate is neither (`"50%"`, which the checker refuses) becomes `<point x y>` and reads back as `{x, y}`,
the same position (`lumilang/SPEC.md`'s Coordinates). A `points` value with no such form is a `TypeError`.
`children` whose entries are not all nodes with XML-name keys (no `class`) stay one attribute in the value syntax.

JSON to XML to JSON gives the same values in the same forms, and every key written as an attribute keeps its place.
The keys an element spells by itself cannot keep theirs: its name is a node's `type`, so `type` comes first, and its
content and child elements follow every attribute (XML has no attribute after content), so `text`, `points`,
`children`, `classes`, `components`, `root`, `layers` and a points `<repeat>`'s coordinates come last. JSON member
order carries no meaning: a document whose keys move draws the same pixels. XML to JSON to
XML is stable after one pass. `node packages/lumilang-xml/roundtrip.mjs PATH...` holds a set of documents to this.

## Formatting

`format.js` lays a document out (WEB-14); lumilang-lsp's formatting, the docs
editor's Format (Shift-Alt-F) and the `lumilang-format` command all call it.

- XML: two-space indentation; a start tag past 100 columns puts each
  attribute on its own line and its `>` or `/>` on the next. A node's
  attributes sort `id`, `class`, the kind's own keys, the keys every widget
  takes, any other, `style`, `at`, `on.*`; a dotted name sorts by its first
  part. `style` from three declarations puts one per line, aligned. One
  `<point>` per line; `<points>` wraps at eight pairs. A label's or
  button's text and every comment are kept as written.
- JSON: two-space indentation, key order kept, an array or object inline
  when it fits in 100 columns.
- Expressions: in JSON a kept `expr` has one space either side of a binary
  operator and after a comma; an expression that does not parse is left as
  written. A value string, in JSON and in an XML attribute, is text and is not
  touched; an object's line break in XML reads as one space.

Formatting twice gives the same text, and the result parses to the same
document but for key order and expression spacing; XML that would not, or
that would lose a comment, is refused.

## Source map

`xmlToJson(xml)` returns `{json, map, text, jsonMap}`. `map` takes a JSON
pointer to the XML spans of its `key` and `value`, and for a string to
`chars`, one XML offset per character, so an offset inside an expression
survives `&lt;`; a `style` declaration's name and value map like an
attribute's, so a finding on one lands inside the `style` attribute. `text` is `JSON.stringify(json, null, 2)` and `jsonMap`
its spans. `mapDiagnostics(conv, diags)` moves each `range: {start, end}`
from offsets in `text` to offsets in the XML; `toXmlOffset` and
`toJsonOffset` move one offset either way. A malformed document throws
`XmlError` with `offset`, `line` and `column`; `parseXml(xml)` returns the
element tree recovery kept and every error.

## Parser

`@xml-tools/parser` (SAP's, pinned 1.0.11, the last release, June 2021):
its CST gives every element, attribute name and attribute value token's
offsets and recovers from half-typed input, which an editor needs. The
five XML entities and character references are decoded here, one offset per
character; a DOCTYPE is accepted and its entities are not. `@xml-tools/ast`
is not used: it drops entity references and CDATA from element text and adds
lodash. `saxes` reports an attribute only at its closing quote, so a value's
start and per-character offsets would need a second scan. HTML parsers
(parse5, htmlparser2) imply and auto-close tags a strict dialect must refuse.

`node packages/lumilang-xml/test_lumilangxml.mjs` in the lumilang-tools repository tests it (`--help`),
after `npm ci` there.
