# SRV-90 — A dense I2C bus the probe called implausible counts as weak evidence for a board whose file declares three or more of its parts there, and never rules a board out

## need

A board with many I2C parts on one bus, such as the Tab5's system bus (touch, two expanders, codec, RTC, IMU, camera),
answers more than the probe's plausibility bound, so the whole bus was discarded: the ranker saw no I2C evidence and
offered nothing, exactly because the bus is rich in devices. The addresses that answered are weak evidence: not a
confirmed part, but three declared parts answering together on the declared pair are unlikely by chance.

## accepts

- a pair with outcome `implausible` and a `seen` list is read by the matcher as an unconfirmed scan; it never makes a part confirmed, never counts as a touch answer and never contradicts any board file
- I2C agrees for a board whose file declares three or more distinct addresses on that pair that `seen` holds; its weight is 1, the lowest, and the shortlist, the candidate and the trace say the basis is `seen` with how many declared parts matched (`i2c_seen`)
- a pair with fewer than three matches, another pair, or no `seen` leaves every ranking as before (vectors differ in no other row, both languages)
- a synthetic Tab5 scan with nine addresses on 31/32 ranks `m5stack-tab5` first through the candidates route and, without `seen`, offers nothing (`test/candidates-p4.test.ts`); the unknown-board averages of the detection simulation and its no-leak canary are unchanged
- the ranked trace row says `decided: seen` with `seen_matched`, so decisions made on a dense list can be counted apart from `pair`
- keep while real sessions with `decided: seen` name the board the person confirms; remove when none does, or one offers a wrong board

## note

Evidence is the DEV session 727fe350 (2026-10-17), whose 31/32 record was `implausible` with no addresses. Expected gain: a Tab5-class board, never offered before, is offered first; no board that had a scan changes. Unverified on glass until a reflashed Tab5 runs a session.
