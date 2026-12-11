# DES-3 — review reads the author's design note and advises when the backdrop is undecided, a drag shows nothing or a stepper has no end stop

## need

`_design` (DES-2) is only a decision if something reads it. The note is dropped before every check (FMT-6), so the reading happens in the MCP's `gate()` on the original document, as advice: never an error, never counted in `ok`. Pressed looks, target size and gap, truncated text and budget are already checked; what is missing is the part that makes a design more than a layout. Tracked in display-fleet-private #152.

## accepts

- a document with no `_design.backdrop` gets one advice finding, rule `design_backdrop`, naming guide topic `backdrops`; `backdrop: "none"` without a `why` gets the same advice asking for the reason; `none` with a `why`, or a named recipe, gets none
- a `drag` whose key nothing reads gets `design_drag_feedback`; a stepper's `clamp` bound with no `disabled` reading that key gets `design_end_stop`
- on a key-only or mono display class, a stop with no `focused` look gets `design_focus`
- none of these changes `ok`, a stage's pass, or the findings count of an error; each carries the guide topic that fixes it
- `review` still answers on the public instance, where the layout judgements are unavailable (private #114): the advice needs no renderer
