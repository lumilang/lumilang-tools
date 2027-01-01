# @lumilang/migrate

Opens a LumiLang design of any older format. Each format has one step to the next; a design goes through every step from its own
format to the newest.

```js
import { migrate } from "@lumilang/migrate";
const { document, from, to } = migrate(JSON.parse(text));   // the design handed in is not changed
```

It throws a `MigrationError` whose `message` is meant for the person who opened the design:

| `code` | when |
|---|---|
| `newer` | the design is in a format this version does not know yet: update |
| `no-form` | a value cannot be written in the next format; `places` lists each `{pointer, why}` |
| `no-format`, `too-deep` | this is no design, or it is nested more than 200 levels deep |

| Format | How to know it | What the step does |
|---|---|---|
| 0 | starts with `"facet": 1`; holds values as objects (`{"$": "temp"}`) | writes `"lumilang": 1`, each value as a text in braces (`"{temp}"`) and the words of the language with `-` (`fill_color` becomes `fill-color`) |
| 1 | `"lumilang": 1` | the newest |

A design that says `"lumilang": 1` is format 1 and comes back as it is, whatever it holds; the checker names what a panel does not
read. A value is converted by the place it ends up in: what a component's parameter is given takes the form its uses ask for. A value
that could mean two things stays as it was and is named in `unsure`.

State keys, ids, event names, state and notes are never touched, so scripts and bindings keep working. One exception: a note
*inside* an old value has no place in a text and is dropped. Keep the original file when you save the new one.

## Rules for a step

1. Every step is kept for ever and runs in order. None is skipped, merged or removed.
2. A released step never changes. `frozen.json` holds the hash of each step and each example, and the tests fail when one differs
   from `main`. A fault in a step is repaired by a later step.
3. A step is one file in `steps/` that imports nothing, with at least one pair in `pairs/<from>-to-<to>/`:
   `name.before.json` and `name.after.json`.

To add one: write the step, add it to `STEPS`, add a `.before.json`, run `node packages/lumilang-migrate/accept.mjs`, read the
`.after.json` it wrote, and run `npm test -w packages/lumilang-migrate`.

## The old designs

`pairs/0-to-1` holds one design with every old value form and every old spelling the store designs used, and the first version of two
store designs. `collection/1` holds designs made for format 1 that together use many different keys and values. They must
open for ever. [collection/README.md](collection/README.md) says where each one comes from.

AGPL-3.0-only; the licence text is in `LICENSE` at the root of the repository.
