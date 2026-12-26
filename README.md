<p align="center">
  <a href="https://lumilang.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/lumilang/.github/main/profile/images/logo-dark.svg">
      <img src="https://raw.githubusercontent.com/lumilang/.github/main/profile/images/logo-light.svg" width="320" alt="LumiLang">
    </picture>
  </a>
</p>

<h1 align="center">LumiLang tools</h1>

<p align="center">The tools that check and format a LumiLang document before a panel draws it.</p>

<p align="center"><a href="https://lumilang.ai">lumilang.ai</a> · <a href="https://lumilang.ai/docs/">Docs</a> · <a href="https://github.com/lumilang/lumilang-engine">Engine</a> · <strong>Tools</strong> · <a href="https://github.com/lumilang/lumilang-interfaces">Interfaces</a> · <a href="https://github.com/lumilang/lumilang-homeassistant">Home Assistant</a></p>

<p align="center">
  <a href="https://lumilang.ai/gallery/#mixer"><img src="https://raw.githubusercontent.com/lumilang/.github/main/profile/images/screens/mixer.webp" width="49%" alt="An audio mixer with faders and level meters for microphone, music, game and chat"></a>
  <a href="https://lumilang.ai/gallery/#excavator"><img src="https://raw.githubusercontent.com/lumilang/.github/main/profile/images/screens/excavator.webp" width="49%" alt="An excavator digging, with its reach, its depth and the load in its bucket"></a>
</p>

<p align="center">Tap a picture to try that screen in your browser.</p>

> LumiLang is an early preview. The language and these tools may still change, and no package is published to npm yet.

## What this repository is

LumiLang describes a screen in one small file (`.lumi.json`), and the engine draws it on microcontrollers like the
ESP32. These tools read such a document before it reaches a panel. They are npm packages in one workspace:

- `packages/lumilangcheck` is the checker. It refuses a document the panel would refuse or draw wrong, and says how
  to fix it. Command: `lumilangcheck`.
- `packages/lumilang-format` is the formatter. It changes layout only, never meaning. Command: `lumilang-format`.
- `packages/lumilang-lsp` is the language server for editors: problems, fixes, completion, hover and colours.
  Command: `lumilang-lsp --stdio`; it also runs in a browser worker.
- `packages/lumilang-xml` is the XML form of a document, converted to and from JSON.
- `packages/lumilang-theme` derives the colours of a theme from one seed colour, as the panel derives them.
- `packages/lumilang-scenes` holds generators for example documents.
- `packages/lumilang-icons` draws icons at the exact pixel size a box needs.
- `packages/ha-catalog` holds Home Assistant's kinds of entities as data.
- `packages/board-import` and `packages/board-fingerprint` read and recognise display boards. They are experimental.

Every message a person reads follows [MESSAGES.md](MESSAGES.md): what is wrong, why it matters on the panel, and one
fix.

## Quick start

You need Node 22 and Git.

```sh
git clone https://github.com/lumilang/lumilang-tools.git && cd lumilang-tools
npm ci
```

Save this document as `hello.lumi.json`:

```json
{
  "lumilang": 1,
  "id": "hello",
  "root": {
    "type": "col",
    "width": "fill",
    "height": "fill",
    "gap": "3mm",
    "align": "center",
    "justify": "center",
    "children": [
      { "type": "label", "text": "Hello, panel" },
      {
        "type": "row",
        "id": "wave",
        "padding": "3mm",
        "background-color": "surface-3",
        "border-radius": "2mm",
        "on": { "tap": { "emit": "hello.wave" } },
        "while": [{ "state": "pressed", "background-color": "accent-container" }],
        "children": [{ "type": "label", "text": "Wave back" }]
      }
    ]
  }
}
```

Check it:

```console
$ npx lumilangcheck hello.lumi.json
accepted — safe to send to this device
```

Now change `"label"` in the first child to `"lable"` and check again:

```console
$ npx lumilangcheck hello.lumi.json
[ FAIL ] schema      root/0/type: "lable" is not a node type: the document is refused. Did you mean "label"?

refused — 1 problem(s); this document is not safe to send
```

`npx lumilang-format --check hello.lumi.json` says whether a file is formatted, and `--write` formats it.
`npx lumilangcheck --emit hello.lumi.json` prints the document as a panel reads it; the renderer of
[lumilang-engine](https://github.com/lumilang/lumilang-engine) draws a picture from that output.

## Tests

```sh
npm test -w packages/lumilang-scenes -w packages/lumilang-theme -w packages/ha-catalog -w packages/board-import
npm run pack:check
```

The tests of `packages/board-fingerprint`, and so a plain `npm test`, first need board data that `npm run generate`
writes from the panel firmware's sources, so they run only in this repository's own CI for now.

## How the repositories fit together

A document says what a screen shows. The tools check it, the engine draws it, and a server such as the Home
Assistant integration sends it to a panel together with the values it shows.

| Repository | What it holds |
|---|---|
| [lumilang-engine](https://github.com/lumilang/lumilang-engine) | The LumiLang language and the engine that draws it. |
| [lumilang-tools](https://github.com/lumilang/lumilang-tools) | The document checker, the formatter and the editor support. |
| [lumilang-interfaces](https://github.com/lumilang/lumilang-interfaces) | The contracts the repositories share: requirements, ids and test vectors. |
| [lumilang-homeassistant](https://github.com/lumilang/lumilang-homeassistant) | LumiLang for Home Assistant: your devices on LumiLang screens. |
| [.github](https://github.com/lumilang/.github) | Shared workflows, the contributor agreement and the organisation profile. |

The engine, the tools and the Home Assistant integration each hold lumilang-interfaces as a submodule; the engine
also holds lumilang-tools. The [organisation page](https://github.com/lumilang) says what is
not public yet.

## Contributing

Pull requests are welcome. Each author signs the contributor licence agreement once per repository; the CLA check on the
pull request links it. See [CONTRIBUTING.md](https://github.com/lumilang/.github/blob/main/CONTRIBUTING.md). Report a security
problem as [SECURITY.md](https://github.com/lumilang/.github/blob/main/SECURITY.md) says.

## Licence

AGPL-3.0-only, see [LICENSE](LICENSE). The licence does not grant the LumiLang name or logo.
