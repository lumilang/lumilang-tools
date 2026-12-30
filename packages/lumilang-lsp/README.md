# @lumilang/lsp

The LumiLang language server. In any editor that speaks the Language Server Protocol it gives a LumiLang design (`*.lumi.json`, and LumiLang XML,
`*.lumi.xml`) what code gets: errors and warnings where the key is, quick fixes, completion, hover, colour swatches, formatting, outline and
semantic highlighting. It runs the same checks as `@lumilang/check`. It also runs in a browser, as a web worker.

## Install

```sh
npm install --save-dev @lumilang/lsp        # Node 18.19 or newer; also installs @lumilang/check, @lumilang/format and @lumilang/xml
npx lumilang-lsp --version
```

The server is `lumilang-lsp --stdio`. Without `--stdio` or `--check` it prints its usage and exits 2.

## Without an editor

```sh
npx lumilang-lsp --check my-design.lumi.json designs/page.lumi.xml     # JSON and XML alike
npx lumilang-lsp --check --fix my-design.lumi.json                     # also apply each fix marked safe
```

```text
$ npx lumilang-lsp --check bad.lumi.json
bad.lumi.json:1:80: error schema: `colour` is not a property of this node: the document is refused. Remove it, or correct its spelling.
lumilang-lsp: 1 file(s) checked, 1 finding(s), 1 of them errors
```

One line per finding on standard output, `FILE:LINE:COL: severity code: message`, then the quick fixes it would offer; a summary on standard error.
Exit 0: no error left; 1: an error; 2: usage (a file that does not exist: `lumilang-lsp: nope.json: no such file`).
For a command that checks a design against one device and prints JSON, use `lumilangcheck` from `@lumilang/check`.

## Neovim (0.11 or newer)

Tried with Neovim 0.11.4 and 0.13.0, headless, on a file with a wrong key: the diagnostic arrives. Neovim 0.9 and 0.10 have no `vim.lsp.config` and stop with `attempt to call field 'config' (a nil value)`: use 0.11 or newer (a distribution's package is often older: check `nvim --version`). Put this in `init.lua` and make sure `lumilang-lsp` is on the
`PATH` (a global install, or `PATH=$PWD/node_modules/.bin:$PATH nvim ...`):

```lua
vim.filetype.add({ pattern = { [".*%.lumi%.json"] = "lumilang", [".*%.lumi%.xml"] = "lumilang_xml" } })
vim.lsp.config("lumilang", { cmd = { "lumilang-lsp", "--stdio" }, filetypes = { "lumilang", "lumilang_xml" } })
vim.lsp.enable("lumilang")
```

The two file types are its own, so the server never attaches to your other JSON files. They get no syntax colours from Neovim unless you
register a tree-sitter parser for them; the server's semantic tokens colour them if your Neovim and colour scheme use LSP highlighting.
`vim.lsp.buf.format()` formats with `@lumilang/format`.

## VS Code

VS Code has no setting that starts a language server for a file pattern; an extension has to. This is the smallest one, in a folder of its own:

```jsonc
// package.json
{
  "name": "lumilang-vscode", "version": "0.0.1", "publisher": "local", "engines": { "vscode": "^1.90.0" },
  "main": "./extension.js",
  "activationEvents": ["workspaceContains:**/*.lumi.json", "workspaceContains:**/*.lumi.xml"],
  "dependencies": { "vscode-languageclient": "9.0.1", "@lumilang/lsp": "0.1.0" }
}
```

```js
// extension.js
const path = require("path");
const { LanguageClient } = require("vscode-languageclient/node");
let client;
exports.activate = () => {
  client = new LanguageClient("lumilang", "LumiLang",
    { command: "node", args: [path.join(path.dirname(require.resolve("@lumilang/lsp")), "server.js"), "--stdio"] },   // or { command: "lumilang-lsp", args: ["--stdio"] } for a global install
    { documentSelector: [{ scheme: "file", pattern: "**/*.lumi.json" }, { scheme: "file", pattern: "**/*.lumi.xml" }] });
  client.start();
};
exports.deactivate = () => client?.stop();
```

Run `npm install` in that folder, then open it in VS Code and press F5 (Extension Development Host). Where there is no F5 (VS Code in a browser,
`code-server`), run `npx @vscode/vsce package` in the folder and install the `.vsix` it writes (`code-server --install-extension lumilang-vscode-0.0.1.vsix`). JSON files
keep VS Code's JSON mode; the server reads LumiLang XML from the `.lumi.xml` name. **Status:** once, by hand, this extension was run in VS Code 1.151 (`code-server` 4.151) by a person
who had only the packed files: it activated, showed the five problems of a faulty design as squiggles and in the Problems panel, a hover, the quick fix `Write "col"`, completion,
and a diagnostic on a `.lumi.xml` file. The server is also exercised in CI by a full stdio session (initialize, diagnostics, completion, hover, formatting, colours, semantic tokens, shutdown, JSON and XML).

## A browser editor

`@lumilang/lsp/worker` is the same server as an ES-module web worker, with no file access (it has no disk). With Vite:

```js
import LumiLangWorker from "@lumilang/lsp/worker?worker";

const worker = new LumiLangWorker();
worker.onmessage = (event) => console.log(event.data);   // JSON-RPC messages, as objects
worker.postMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { processId: null, rootUri: null, capabilities: {} } });
worker.postMessage({ jsonrpc: "2.0", method: "initialized", params: {} });
worker.postMessage({ jsonrpc: "2.0", method: "textDocument/didOpen", params: { textDocument: { uri: "file:///a.lumi.json", languageId: "json", version: 1, text } } });
// then: a textDocument/publishDiagnostics message
```

Hand the messages to your editor's LSP client as its transport (they are plain LSP, nothing added). The chunk holds third-party code under its own licences: see THIRD-PARTY.md. **Status:** CI builds this with Vite 8 (one worker chunk of about 1.1 MB, 0.3 MB compressed, no build warning), checks that the chunk names no Node-only module, and runs it in Node
against a stand-in for `self`, which answers `initialize` and publishes the diagnostic. Once, by hand, the same import built with Vite 6 was run in headless Chromium behind a small
CodeMirror editor, which showed the five markers of a faulty design with no console error. The editor is not part of the package: the worker speaks LSP, and the page connects it to the editor it uses.

Because a worker has no disk, the page sends what the server would have read from files: the notification `lumilang/context` with `{ uri, state, manifest }`
(the state keys and defaults, and the device manifest for capability checks; an omitted key keeps its last value). Outside a browser the server reads
`<name>.state.json` beside the design and the component libraries from the nearest `lib/` folder above it.

## What it offers

Diagnostics with quick fixes (the findings of `@lumilang/check`, at the key, and for XML at the XML line), completion of keys, values, state names and
expression functions, hover, go to a component's definition, colours (`textDocument/documentColor`), outline, formatting (`@lumilang/format`),
semantic tokens, and signature help inside the braces of a value string. A finding that names no place is sent as a `lumilang/unlocated` notification
(`{ uri, version, findings: [{ severity, message }] }`) for a client that wants to list it; other clients ignore it.

Semantic tokens, for a theme: `property` (with the modifiers `layout`, `paint`, `events`, `structure` for the category of a key), `type` (a node type), `string`, `number`,
`colour`, `class`, `label`, `event`, `binding`, `operator`, `punctuation`, `function`, `variable`, `parameter`; a name nothing binds is `unknown`.

From JavaScript: `import { diagnose, complete, hover, serve } from "@lumilang/lsp"`; `serve(connection)` takes any other LSP connection.

AGPL-3.0-only; the licence text is in `LICENSE`. Released at the same version as `@lumilang/check`, `@lumilang/format` and `@lumilang/xml`.
