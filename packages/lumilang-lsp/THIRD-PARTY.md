# Third-party code

`@lumilang/lsp` is AGPL-3.0-only (see LICENSE). It depends on the packages below, which npm installs beside it under their own licences, each with its
licence text in its own folder in `node_modules`. The browser worker (`@lumilang/lsp/worker`) is different: a bundler such as Vite copies their code into
the one chunk it builds, so whoever ships that chunk ships these notices with it.

| package | licence | comes with |
|---|---|---|
| jsonc-parser 3.3.1 | MIT | lsp |
| vscode-languageserver 11.0.2, vscode-jsonrpc, vscode-languageserver-protocol, vscode-languageserver-types 3.18.6 | MIT | lsp |
| vscode-languageserver-textdocument 1.0.16 | MIT | lsp |
| json-schema-library 9.3.5 and its dependencies (@sagold/json-pointer, @sagold/json-query, deepmerge, ebnf, fast-copy, fast-deep-equal, smtp-address-parser with nearley, moo, discontinuous-range, randexp, ret, railroad-diagrams, commander, valid-url) | MIT, except moo (BSD-3-Clause), railroad-diagrams (CC0-1.0) and valid-url (MIT text in its LICENSE file, no field in its package.json) | @lumilang/check |
| @xml-tools/parser 1.0.12, chevrotain 7.1.1, regexp-to-ast 0.5.0 | Apache-2.0 (regexp-to-ast: MIT) | @lumilang/xml |

The versions are those of the 0.1.0 release set.
