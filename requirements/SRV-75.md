# SRV-75 — A unit with touch is confirmed only by a judged pass or the owner's word that it has none, a unit shown to lack touch is never blocked, and untestable excuses nothing

## need

A board with a GT911 answered untestable because the probe drives only the FT5x06, and a verdict of untestable with a cause confirmed it with no tap at all. A touch test that cannot run must not read as passed.

## accepts

- touch is required only when the unit has touch, decided by evidence on the touch bus: an ACK or id at the controller's address on the touch pins means present; a clean scan on those pins together with a no-touch variant in the board data means absent
- boards come with and without touch: a round 1.28 inch board C has a CST816, N has none
- present, the touch step comes before confirm and nothing past it (confirm, install offer, contribution) is reachable without a judged verdict; absent is recorded as `absent`, the step is skipped and the summary shows it, and absent never blocks setup
- present with no driver is `untestable` and blocks confirmation until the panel's corner test passes or the owner says no touch
- a verdict is a judged pass, `absent`, or the owner's answer no; a unit with a present touch part and only an untestable line is refused touch-unverified
- an owner's no for a candidate that declares touch is recorded and honoured, and caps the confirmation weight at none; I do not know stays unverified
- a part without a probe driver is tested by the panel's own corner test after the install, judged by the same function
- no timer ends the wait for a tap; the owner may always stop or say the screen has no touch
- a session counts toward board confirmations, experimental confirmations and promotion only with such a verdict; unclear, fail, touch_denied or a missing verdict while required weighs nothing
- host tests cover the GT911 untestable refusal, the owner's no, touch_denied and the weight vector, and removing a check fails one (lumilang-fleet-api steps and glass tests)

## note

The owner decided on 2026-10-16 that a touch test is required on a unit with touch, and corrected the same day that boards exist with and without it. Amends SRV-61 (the verdict set) and SRV-37 (the features are computed by the judge). Unverified on glass.
