# lumilang-lsp

1. Install: `npm ci --prefix lumilang && npm ci --prefix tools/lumilang-lsp && npm ci --prefix tools/lumilang-xml`; the server is `node <repo>/tools/lumilang-lsp/server.js --stdio`.
2. Neovim 0.11+: `vim.filetype.add({ pattern = { [".*%.lumilang%.json"] = "json.lumilang" } })`, then
3. `vim.lsp.config("lumilang", { cmd = { "node", "<repo>/tools/lumilang-lsp/server.js", "--stdio" }, filetypes = { "json.lumilang" } })` and `vim.lsp.enable("lumilang")`.
4. VS Code: a `vscode-languageclient` extension, or any generic LSP-client extension, running that command for `**/*.lumi.json`.
5. It checks with `lumilang/lumilangcheck.js` and documents from `lumilang/lumilang.schema.json`; `node tools/lumilang-lsp/test_lsp.mjs` tests it.
6. State names are checked, completed and shown on hover from `<name>.state.json` beside the document; the docs page sends its state, board and theme as a `lumilang/context` notification instead.
7. Colour values come from `tokens.js`, `lumilang/theme.py json`'s table; `node tools/lumilang-lsp/test_lsp.mjs --write-tokens` regenerates it after a theme change.
8. LumiLang XML (`tools/lumilang-xml/SPEC.md`): a document with languageId `xml` or a `.lumi.xml` name gets the same diagnostics, fixes, hover, colours and symbols at XML ranges, and element and attribute completion; give Neovim `[".*%.lumilang%.xml"] = "xml.lumilang"` and VS Code `**/*.lumi.xml` the same command.
9. Inside an expression (a JSON `expr` string, XML's `{= ...}`) completion offers the state keys, repeat bindings and rule names (`i`, `tick`, `progress`...) bound where it sits and the functions, with signature help and hover.
10. Inside a node's `style` (JSON, or XML's `style="bg: surface_3; radius: 2mm"`) keys and values complete and hover as a class's do; two quick fixes inline a class used by one node into its `style` and extract a `style` into a new class.
11. `textDocument/semanticTokens/full` colours what each word is: node types, keys by category (`layout`/`paint`/`events` modifiers), expression numbers, operators, functions, state names, repeat variables and unknown names, bindings, class/id/verb references and values with units. The docs editor draws them itself (`docs/src/lib/semantic.js`): @codemirror/lsp-client 6.3 has no semantic tokens.
12. A finding that names no node, key or style is never an inline diagnostic: the server sends it as a `lumilang/unlocated` notification (`{uri, version, findings: [{severity, message}]}`), which the docs editor lists below the text and other editors ignore.
13. Formatting (`textDocument/formatting`) lays a document out with `tools/lumilang-xml/format.js`, the formatter `tools/lumilang_format.js` and the docs editor's Format use (WEB-14).
14. Components (`lumilang/SPEC.md` §6): an instance's keys complete to its component's parameters and placement keys, `type` and a `{"param": …}` complete to the document's components and parameters, hover shows a component's parameters and defaults, and go-to-definition (`textDocument/definition`) leads from an instance, one of its parameters or a `param` to the declaration; in XML too.
