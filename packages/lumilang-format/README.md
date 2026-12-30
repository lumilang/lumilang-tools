# @lumilang/format

Lays out LumiLang designs, JSON or XML, the way the language server and the docs editor do: indentation and expression spacing only.
It refuses (and changes nothing) rather than write text that would parse to a different design.

```sh
npm install --save-dev @lumilang/format            # Node 18.19 or newer; also installs @lumilang/check and @lumilang/xml
npx lumilang-format my-design.lumi.json            # print the formatted design
npx lumilang-format --write designs/*.lumi.json    # rewrite the files in place
npx lumilang-format --check designs/*.lumi.json    # change nothing; exit 1 naming each file that is not formatted
cat x.lumi.json | npx lumilang-format --stdin json # standard input to standard output (or: --stdin xml)
```

```text
$ npx lumilang-format --check bad.lumi.json
bad.lumi.json: not formatted - lumilang-format --write bad.lumi.json
$ echo $?
1
```

A `.xml` file is read as LumiLang XML, anything else as LumiLang JSON.

| exit code | meaning |
|---|---|
| 0 | formatted (or written) |
| 1 | a file is not formatted (`--check`), or a file is not a design the formatter can read |
| 2 | the command line is wrong or a file cannot be read: `lumilang-format: nope.json: no such file` |

In CI, `npx lumilang-format --check designs/*.lumi.json` is the whole job.

```js
import { formatJson, formatXml } from "@lumilang/format";
const text = formatJson(source);      // throws if the result would not parse to the same design
```

AGPL-3.0-only; the licence text is in `LICENSE`. Released at the same version as `@lumilang/check`, `@lumilang/xml` and `@lumilang/lsp`.
