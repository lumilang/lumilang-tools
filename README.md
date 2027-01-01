<p align="center">
  <a href="https://lumilang.ai">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/lumilang/.github/main/profile/images/logo-dark.svg">
      <img src="https://raw.githubusercontent.com/lumilang/.github/main/profile/images/logo-light.svg" width="320" alt="LumiLang">
    </picture>
  </a>
</p>

<h1 align="center">LumiLang tools</h1>

<p align="center">Find what is wrong with a screen before a panel has to.</p>

<p align="center"><a href="https://lumilang.ai">lumilang.ai</a> · <a href="https://lumilang.ai/docs/">Docs</a> · <a href="https://github.com/lumilang/lumilang-engine">Engine</a> · <strong>Tools</strong> · <a href="https://github.com/lumilang/lumilang-interfaces">Interfaces</a> · <a href="https://github.com/lumilang/lumilang-firmware">Firmware</a> · <a href="https://github.com/lumilang/lumilang-homeassistant">Home Assistant</a></p>

<p align="center">
  <a href="https://lumilang.ai/gallery/#mixer"><img src="https://raw.githubusercontent.com/lumilang/.github/main/profile/images/screens/mixer.webp" width="49%" alt="An audio mixer with faders and level meters for microphone, music, game and chat"></a>
  <a href="https://lumilang.ai/gallery/#excavator"><img src="https://raw.githubusercontent.com/lumilang/.github/main/profile/images/screens/excavator.webp" width="49%" alt="An excavator digging, with its reach, its depth and the load in its bucket"></a>
</p>

<p align="center"><sub>Real renders by the LumiLang engine. Tap one to try it in your browser.</sub></p>

> LumiLang is growing fast, and your feedback shapes it: [tell us](https://github.com/lumilang/lumilang-tools/issues) what works and what you would like next.
> The language and these tools may still change between versions. The packages run from this repository; they are not on npm yet.

## What it is

A LumiLang screen is one small file (`.lumi.json`). These npm packages read it before it reaches a panel: they refuse
what the panel would refuse or draw wrong, and say what to fix.

| Package | What it does |
|---|---|
| [`lumilangcheck`](packages/lumilangcheck) | The checker. Command `lumilangcheck`. |
| [`lumilang-format`](packages/lumilang-format) | The formatter: layout only, never meaning. |
| [`lumilang-lsp`](packages/lumilang-lsp) | Editor support: problems, fixes, completion, hover and colours. |
| [`lumilang-xml`](packages/lumilang-xml) | The XML form of a document, to and from JSON. |
| [`lumilang-migrate`](packages/lumilang-migrate) | Opens a design made for an older format. |
| [`lumilang-theme`](packages/lumilang-theme) | A theme's colours from one seed colour. |
| [`lumilang-scenes`](packages/lumilang-scenes) | Generators for example documents. |
| [`lumilang-icons`](packages/lumilang-icons) | Icons at the exact pixel size a box needs. |
| [`ha-catalog`](packages/ha-catalog) | Home Assistant's kinds of entities as data. |
| [`board-import`](packages/board-import), [`board-fingerprint`](packages/board-fingerprint) | Read and recognise display boards. Experimental. |

Every message a person reads follows [MESSAGES.md](MESSAGES.md): what is wrong, why it matters on the panel, one fix.

## Quick start

You need Node 22 and Git.

```sh
git clone https://github.com/lumilang/lumilang-tools.git && cd lumilang-tools
npm ci
```

Save this as `hello.lumi.json`, with its one deliberate typo:

```json
{
  "lumilang": 1,
  "id": "hello",
  "root": {
    "type": "col",
    "width": "fill",
    "height": "fill",
    "children": [{ "type": "lable", "text": "Hello, panel" }]
  }
}
```

```console
$ npx lumilangcheck hello.lumi.json
[ FAIL ] schema      root/0/type: "lable" is not a node type: the document is refused. Did you mean "label"?

refused — 1 problem(s); this document is not safe to send
```

Fix the typo and the answer is `accepted`; add `--manifest panel.json` (what a device reports about itself) and it ends `accepted — safe to send to this device`. `npx lumilang-format --write hello.lumi.json`
formats the file. To see it drawn, use the renderer of the [engine](https://github.com/lumilang/lumilang-engine#quick-start)
on the output of `npx lumilangcheck --emit hello.lumi.json`.

<details>
<summary><strong>Running the tests</strong></summary>

```sh
npm test -w packages/lumilang-scenes -w packages/lumilang-theme -w packages/ha-catalog -w packages/board-import
npm run pack:check
```

To pack and try the four packages that go out together (`@lumilang/check`, `xml`, `format`, `lsp`), at one version, as a stranger would get them:

```sh
npm run release:check                         # one version, exact pins, a LICENSE each, "private": true still set
npm run release:pack -- --out /tmp/rel        # four tarballs, in publishing order, and SHA256SUMS
bash scripts/outsider.sh /tmp/rel             # installs only those into an empty folder and uses everything (CI: npm-packages)
bash scripts/outsider-nvim.sh /tmp/rel        # the Neovim setting of the language server's README, headless
```

Nothing publishes: every package stays `"private": true`, which npm refuses to publish, until the owner decides otherwise; `release:check` fails if it disappears.
`npm run release:pack` is the only command to prepare a release; the order to publish in is check, xml, format, lsp.

A plain `npm test` also runs `board-fingerprint`, which first needs board data generated from the panel firmware's
sources (`npm run generate`). That step does not yet work from a fresh public checkout.

</details>

## The LumiLang family

**A document** says what a screen shows. The **tools** check it, the **engine** draws it, the **firmware** puts it on a
board, and a server such as **Home Assistant** sends it there together with the values it shows.

| Repository | Its part |
|---|---|
| [lumilang-engine](https://github.com/lumilang/lumilang-engine) | The LumiLang language, and the engine that draws it. |
| **lumilang-tools** (you are here) | Checks and formats a document before a panel gets it. |
| [lumilang-firmware](https://github.com/lumilang/lumilang-firmware) | Turns an ESP32 board with a display into a panel. |
| [lumilang-homeassistant](https://github.com/lumilang/lumilang-homeassistant) | Puts your Home Assistant devices on panels. |
| [lumilang-interfaces](https://github.com/lumilang/lumilang-interfaces) | What the repositories agree on: requirements, ids, test vectors. |
| [.github](https://github.com/lumilang/.github) | Shared workflows, the contributor agreement, the organisation page. |

## Contributing and licence

Pull requests are welcome, see [CONTRIBUTING.md](https://github.com/lumilang/.github/blob/main/CONTRIBUTING.md). Report a security problem as [SECURITY.md](https://github.com/lumilang/.github/blob/main/SECURITY.md) says.

AGPL-3.0-only, see [LICENSE](LICENSE). The licence does not grant the LumiLang name or logo.
