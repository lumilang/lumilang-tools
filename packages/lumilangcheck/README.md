# @lumilang/check

Checks a LumiLang design before it goes to a panel. It refuses what the panel would refuse or draw wrong: an unknown key, a wrong value,
a bad expression, a touch target that is too small, a node a given device cannot draw. One command, one JavaScript API, no network.

LumiLang is the JSON format (also written as XML) that a panel draws; a file of it is a **design**. This package is its checker.

## Install and run

```sh
npm install --save-dev @lumilang/check        # Node 18.19 or newer
npx lumilangcheck my-design.lumi.json
```

```text
$ npx lumilangcheck bad.lumi.json
[ FAIL ] schema      root/colour: `colour` is not a property of a label: the document is refused. Remove it, or correct its spelling.

refused — 1 problem(s); this document is not safe to send
$ echo $?
1
```

A design that passes ends with `accepted`. Give it a folder to check every `*.lumi.json` under it, several files, or `-` for standard input:

```sh
npx lumilangcheck designs/                 # a folder, searched recursively (node_modules and dot folders are skipped)
npx lumilangcheck a.lumi.json b.lumi.json
cat x.lumi.json | npx lumilangcheck -
```

### Check against one device

Without `--manifest` a design is checked against the language only, and the last line says so. A device's capability manifest (the JSON a
panel reports about itself: the node types, fonts, features and budgets it has) adds the capability and budget checks:

```sh
npx lumilangcheck my-design.lumi.json --manifest panel.json     # "accepted — safe to send to this device"
```

A manifest is a JSON object; the checker reads `types` (the node types the panel draws), `features`, `fonts`, `panel` (`w`, `h` in pixels and
`dpi`), and the budgets `max_nodes` and `pool_bytes`. The panel's own firmware is the source of the real one. To try the command, a small one
written by hand does:

```json
{ "types": ["label", "col", "row"], "features": ["inline_values"], "panel": { "w": 240, "h": 240, "dpi": 150 } }
```

A file with none of those keys is refused as "not a panel manifest", so a wrong file cannot pass as a device.

## Exit codes

| code | meaning |
|---|---|
| 0 | every design accepted |
| 1 | at least one design refused (also: a file that is not valid JSON) |
| 2 | the command line is wrong: no such file, a folder with no design in it, an unknown option, a manifest that is not JSON |

A fault of the second kind is one line on standard error, `lumilangcheck: nope.json: no such file`, never a stack trace.

## In a CI job

The exit code is enough: the job fails when a design is refused.

```yaml
# GitHub Actions
- uses: actions/setup-node@v4
  with: {node-version: 22}
- run: npx --yes -p @lumilang/check lumilangcheck designs/ --manifest panel.json
```

`--json` prints one JSON object instead of the lines (same exit code), for a script, an annotation step or a report:

```sh
npx lumilangcheck designs/ --json | jq -r '.documents[] | select(.accepted | not) | .file as $f | .problems[] | "\($f): \(.rule): \(.message)"'
```

```json
{
  "tool": "lumilangcheck",
  "version": "0.1.0",
  "device_checked": false,
  "accepted": false,
  "documents": [
    {
      "file": "bad.lumi.json",
      "accepted": false,
      "problems": [
        {"severity": "error", "rule": "schema", "where": "root/colour",
         "message": "`colour` is not a property of a label: the document is refused", "fix": "Remove it, or correct its spelling"}
      ]
    }
  ]
}
```

`severity` is `error` (refuses), `warning` or `info`; `rule` is a stable code; `where` is the place in the design (or `null`); `fix` is one action.
`device_checked` is `false` when no `--manifest` was given. Only an `error` makes `accepted` false.

## Other options

```text
--state state.json   the state keys the design reads, with defaults, so a misspelt key is found
--lib dir            a component library for `use` (repeatable)
--still              hold the design to the `still` goal (no motion)
--fix [--dry-run]    apply every safe fix in place and say what changed (--dry-run only says it)
--emit               print the design as the panel reads it
--version, --help
```

`lumilang-format` (package `@lumilang/format`) lays a design out; `lumilang-lsp` (`@lumilang/lsp`) checks LumiLang XML and runs the editor server.

## From JavaScript

```js
import { check, line } from "@lumilang/check";

const findings = check({ lumilang: 1, id: "x", root: { type: "label", colour: 1 } }, { manifest });
for (const f of findings) console.log(f.severity, f.rule, line(f));
```

`check(design, { manifest, state, libs, still })` returns findings: `severity`, `rule`, `message`, `fix`, `where`. The package is ESM with
TypeScript declarations; the other entry points (`@lumilang/check/lumilangfix`, `/lumilanglib`, `/lumilanginterface` ...) are listed in its `package.json`.
Other commands it installs: `lumilanglib` (resolve a design's `use`, build a component library) and `lumilanginterface` (the state keys of a design, for binding them).

### How much work a check may be

A check counts its steps, not its time, so a document gets the same answer on every machine. The limit is 1,000,000 steps (`work.js`); the most involved real design takes 66,000. Past it the check answers with what it found so far and an error of the rule `too-involved`. `withWork(run, limit)` from `@lumilang/check/work` sets another limit for everything checked inside `run`.

## Release

The language server (`@lumilang/lsp`), `@lumilang/format` and `@lumilang/xml` are released at the same version as this package; their versions are pinned to each other.

AGPL-3.0-only; the licence text is in `LICENSE`.
