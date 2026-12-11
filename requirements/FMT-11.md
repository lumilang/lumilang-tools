# FMT-11 — lumilangcheck names the nodes a keypad cannot reach and the screens that cost many presses, for the input a target says it has

## need

A document written for touch works on a keyed board only if its stops are
few, in reading order and reach every action. Nothing tells an author that a
slider has no key route, that a screen has 14 stops on a one-key board, or
that the order jumps backwards. lumilangcheck is the gate every caller shells
out to.

## accepts

- the schema and renderer accept `focusable` (bool), `focus_order` (number >= 1), `focus_group` (bool) and `autofocus` (bool) together (`test_lumilang.py` holds them to each other, UI-7)
- the manifest names the target's input (`touch`, the key class, `encoder`); with none named, nothing new is reported
- on a key target lumilangcheck warns, one line each with a kebab-case code from MESSAGES.md: no focusable node on a screen; a node only a finger reaches (`on.change` without `drag`, `on.hold` as the only route); more than 8 stops on one key, 12 on two or three; `focus_order` used; a stop order that runs against the layout
- on a key target lumilangcheck warns, one line each with a kebab-case code from MESSAGES.md: an edit of more than 20 steps; dots as stops beside arrows; a `focus_group` inside a group; `autofocus` twice in a scope
- none of them is an error: a touch document stays valid on every target

## note

Waits on UI-100's focus engine: the schema may not list a property the
renderer does not read.
