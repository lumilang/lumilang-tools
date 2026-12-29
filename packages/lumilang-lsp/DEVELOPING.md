# @lumilang/lsp: developing it

The working notes of the package (what each feature does and which test covers it); the README is for people who install it. Not part of the npm package.

1. Install the package; the server is `lumilang-lsp --stdio` (in display-fleet, `node_modules/.bin/lumilang-lsp` after `npm ci`). A browser runs `@lumilang/lsp/worker` as a module web worker; `serve(connection, { readState })` from the main entry takes any other pipe.
2. Neovim 0.11+: `vim.filetype.add({ pattern = { [".*%.lumilang%.json"] = "json.lumilang" } })`, then
3. `vim.lsp.config("lumilang", { cmd = { "lumilang-lsp", "--stdio" }, filetypes = { "json.lumilang" } })` and `vim.lsp.enable("lumilang")`.
4. VS Code: a `vscode-languageclient` extension, or any generic LSP-client extension, running that command for `**/*.lumi.json`.
5. It checks with `@lumilang/check` and documents from its `lumilang.schema.json`; display-fleet's `node tools/lumilang-lsp/test_lsp.mjs` tests it.
6. State names are checked, completed and shown on hover from `<name>.state.json` beside the document; the docs page sends its state, board and theme as a `lumilang/context` notification instead.
7. Colour values come from `tokens.js`, display-fleet's `lumilang/theme.py json` table; `node tools/lumilang-lsp/test_lsp.mjs --write-tokens` there regenerates it after a theme change.
8. LumiLang XML (`@lumilang/xml`'s `SPEC.md`): a document with languageId `xml` or a `.lumi.xml` name gets the same diagnostics, fixes, hover, colours and symbols at XML ranges, and element and attribute completion; give Neovim `[".*%.lumi%.xml"] = "xml.lumilang"` and VS Code `**/*.lumi.xml` the same command.
9. Inside the braces of a value string (`"Temp {fixed(temp, 1)} °C"`; in JSON, and in LumiLang XML in an attribute or an element's text; also while it does not compile yet) and inside a group's kept `expr` string, completion offers the state keys, repeat bindings and rule names (`i`, `g.uptime`, `progress`...) bound where it sits and the functions, with signature help; after a number it offers its units, and in the quotes of a class value the style names. Hover shows a key's state value, a function, a unit (in pixels on the page's board for `mm`), a quoted class's style and a group value. A key the state and the repeat do not provide is a warning, "nothing named 'x'", on each place the string reads it, with the nearest key as its fix.
10. Inside a node's `style` (JSON, or XML's `style="bg: surface-3; radius: 2mm"`) keys and values complete and hover as a class's do; two quick fixes inline a class used by one node into its `style` and extract a `style` into a new class.
11. `textDocument/semanticTokens/full` gives every word a class, the same for a construct in JSON and in XML; display-fleet's docs editor draws them itself (`docs/src/lib/semantic.js`, since @codemirror/lsp-client 6.3 has no semantic tokens) and colours its lexical layer from the same `docs/src/style.css` variables. The legend:

    | token (modifiers)                  | what                                                            | colour           |
    |------------------------------------|-----------------------------------------------------------------|------------------|
    | `property`                         | any other key or attribute                                      | `--hl-key`       |
    | `property` `layout`/`paint`/`events` | a key by category                                             | `--hl-layout`, `--hl-paint`, `--hl-events` |
    | `property` `structure`             | `lumilang`, `classes`, `root`, `layers`, `children`, `points`; XML's `<lumilang>`, `<classes>`, `<class>`, `<layer>`, `<point(s)>` | `--hl-structure` |
    | `type`                             | a node type: a `type` value, an XML element named by one        | `--hl-type`      |
    | `string`, `number`, `colour`       | a plain value; a number, boolean or unit; a colour token or hex | `--hl-string`, `--hl-number`, `--hl-colour` |
    | `class`, `label`, `event`          | a class name, an id or route end, a verb                        | `--hl-class`, `--hl-label`, `--hl-events` |
    | `binding`, `operator`              | `$`/`expr`; a value string's `{`, `}` and the quotes round one that starts or ends with a brace; an operator | `--hl-syntax` |
    | `punctuation`                      | an expression's `(`, `)`, `,`; XML value brackets and separators | `--hl-punct`    |
    | `function`, `variable`, `parameter` | a function; a state name (`defaultLibrary`: a rule name); a repeat variable | `--hl-function`, `--hl-state` (`--hl-builtin`), `--hl-param` |
    | any, `unknown`                     | a name nothing binds there                                      | `--hl-unknown`, dotted underline |

12. A finding that names no node, key or style is never an inline diagnostic: the server sends it as a `lumilang/unlocated` notification (`{uri, version, findings: [{severity, message}]}`), which the docs editor lists below the text and other editors ignore.
13. Formatting (`textDocument/formatting`) lays a document out with `@lumilang/format`, the formatter the `lumilang-format` command and the docs editor's Format use (WEB-14).
14. Components (display-fleet's `lumilang/SPEC.md` §6): an instance's keys complete to its component's parameters and placement keys, `type` and a `{"param": …}` complete to the document's components and parameters, hover shows a component's parameters and defaults, and go-to-definition (`textDocument/definition`) leads from an instance, one of its parameters or a `param` to the declaration; in XML too.
15. `lumilang-lsp --check FILE...` prints, without an editor, what one shows: each diagnostic at FILE:LINE:COL for JSON and XML, with its quick fixes; `--fix` applies, in turn, each fix the checker marks safe, as `lumilangcheck --fix` does. A fix the checker states as an operation or names as a word is a quick fix.
