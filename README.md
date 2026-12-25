# lumilang-tools

The LumiLang tools as npm packages, one workspace: `packages/lumilangcheck` (schema, `names.json`, expression grammar, checker, `lumilangcheck`), `packages/lumilang-xml`, `packages/lumilang-format` (`lumilang-format`), `packages/lumilang-lsp` (`lumilang-lsp --stdio`, and a browser worker), `packages/lumilang-scenes` (pure generators for the example documents and a registry of them) and `packages/lumilang-theme` (the colour derivation and the theme message, dependency-free; `npm test` runs both).

- Every message a person reads is written to [MESSAGES.md](MESSAGES.md): what is wrong, why it matters on the panel, one fix.
- `npm ci`, `npm run generate` (board-fingerprint's corpus, library and vectors, from the lumilang-firmware commit `upstream.json` pins; `LUMILANG_FIRMWARE=<dir> npm run generate` uses a checkout), then `npm test` (lumilang-scenes), `npm run pack:check` (`npm pack --dry-run`, types built by `tsc` from JSDoc) and `bash test_pack.sh` (tarballs installed in an empty directory, each CLI run by `npx`).
- A pull request that changes `packages/board-fingerprint/` or `packages/board-import/` also runs `chain with display-fleet` (`.github/workflows/chain.yml`, not required, about 2 minutes): display-fleet main's probe golden records, console test and host identify run against that change and name the display-fleet commit tested; `pack` stays the required check.
- Every package is `"private": true` and `UNLICENSED`: nothing is published. Versions are 0.x semver and move together.
- ESM, Node 18.19 or newer; a bundler takes each package's `browser` condition, so no `node:fs` shim is needed.

## Depending on it

display-fleet holds this directory at `lumilang-tools/`; its root `package.json` links each package (`"@lumilang/check": "file:lumilang-tools/packages/lumilangcheck"`), one `npm ci` installs them with their dependencies, and every caller imports the package name or runs `node_modules/.bin/<cli>`, never a path inside it.

display-fleet-private (the MCP server) today copies these sources into `vendor/display-fleet/` with `scripts/sync-display-fleet.sh`. To depend instead:

1. Add this repository as a submodule at `lumilang-tools/`, pinned to a tagged commit.
2. Add the same four `file:` links to its `package.json`, drop the vendored `.js`/`.json` copies from the sync script's `FILES`, and drop the dependencies the packages now bring (`@xml-tools/parser`, `json-schema-library`, `jsonc-parser`, `vscode-languageserver*`).
3. Import `check` from `@lumilang/check`, `xmlToJson`/`XmlError` from `@lumilang/xml`, and `checkDiagnostics`/`xmlDiagnose` from `@lumilang/lsp`; the examples, `manifest.example.json` and `render.wasm` stay vendored from display-fleet.

A private registry (e.g. GitHub Packages for this org) would replace step 1 with a version range; that is a decision to take, not a default.
