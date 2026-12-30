# WEB-90 — The checker, the XML form, the formatter and the language server are packed as one set at one version, and a stranger who installs only those four files can use all of it

## need

People outside this repository will install the render checker (`@lumilang/check`) and the language server (`@lumilang/lsp`) from npm, and
the language server cannot install without the three packages it pins. Nothing is published yet (the owner's step); until then the packed
files are the only thing that can be proved. A package that crashes with a stack trace on a missing file, ships without its licence text
or sends its reader to a repository that is archived is not ready, however well its own tests pass.

## accepts

- `npm run release:pack` packs check, xml, format and lsp, in that order, all at one version with exact pins between them; `npm run release:check` fails when the versions or pins differ, a package lacks a LICENSE equal to the root's, or `"private": true` has been removed (only the owner removes it: nothing publishes)
- `scripts/outsider.sh` installs those four tarballs and nothing else into an empty folder outside the repository and, on Node 18.19, 22 and the current LTS, runs every command (exit codes 0, 1, 2 and `--version`), imports every export, runs a stdio session against `lumilang-lsp` (JSON and XML), compiles a strict TypeScript project with `skipLibCheck: false` that imports every export, and builds `@lumilang/lsp/worker` with Vite without a warning and runs the built chunk; it needs no board data
- `scripts/outsider-nvim.sh` runs the Neovim setting of the language server's README, taken from the README itself, in Neovim 0.11.4, and a diagnostic arrives
- a fault the person caused (a missing file, a directory, a manifest that is not JSON, an unknown option, a bare `lumilang-lsp`) is one line `<command>: <message>` and exit 2, never a stack trace; text that is not JSON is a refusal (exit 1) in a sentence
- `lumilangcheck` takes several files, a folder (every `.lumi.json` under it) or `-`; `--json` prints one object with each design's accepted flag and problems (`severity`, `rule`, `where`, `message`, `fix`); without `--manifest` the last line says the design was not checked against a device
- a document that is `null`, or nested past the panel's 32 levels (5,000 or 300,000 deep), is refused in a sentence by `lumilangcheck` and `lumilang-lsp --check`, with no stack trace and without reading the tree; 20,000 labels in one column are checked in under 15 s; a language server request it cannot answer returns nothing and never stops the server
- a file with a byte order mark is read; a syntax error names its line and column; a link inside a folder named is not followed; a `--manifest` that has none of a manifest's keys is refused as "not a panel manifest"
- `lumilang-lsp --check` refuses a member name said twice, as `lumilangcheck` does, and a `library.json` that is not JSON never silences the document's own findings
- the proof fails when `--fix` or `--emit` is broken, and when the worker chunk reaches for a Node-only module (Vite names it "externalized for browser compatibility"); neither is covered by the README examples alone
- the shipped files name no `display-fleet` (the archived repository), except the name of the theme contract's own data
- every command has `--version`; `lumilang-lsp --check` summarises on standard error when it finds nothing
- the four READMEs name no repository that is not in the pack, no requirement id and no test command that is not in the pack, and give: what it is, the install line, an example with its real output, the exit codes, and for the language server Neovim, VS Code and a browser editor with what was and was not run

## note

Amends WEB-15 in lumilang-interfaces, which still says a README is at most 20 lines and that the packages are UNLICENSED with no LICENSE file: the READMEs are for a
stranger now and the four carry the AGPL-3.0-only text. Not in scope: the other six packages (scenes, theme, ha-catalog, board-import, board-fingerprint,
icons: each has its own gaps, listed in the pull request that brought this), the render-to-picture command and a local MCP server (design notes only), publishing.
