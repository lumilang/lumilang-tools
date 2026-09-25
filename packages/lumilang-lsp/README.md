# lumilang-lsp

1. Install: `npm ci --prefix lumilang && npm ci --prefix tools/lumilang-lsp`; the server is `node <repo>/tools/lumilang-lsp/server.js --stdio`.
2. Neovim 0.11+: `vim.filetype.add({ pattern = { [".*%.lumilang%.json"] = "json.lumilang" } })`, then
3. `vim.lsp.config("lumilang", { cmd = { "node", "<repo>/tools/lumilang-lsp/server.js", "--stdio" }, filetypes = { "json.lumilang" } })` and `vim.lsp.enable("lumilang")`.
4. VS Code: a `vscode-languageclient` extension, or any generic LSP-client extension, running that command for `**/*.lumi.json`.
5. It checks with `lumilang/lumilangcheck.js` and documents from `lumilang/lumilang.schema.json`; `node tools/lumilang-lsp/test_lsp.mjs` tests it.
