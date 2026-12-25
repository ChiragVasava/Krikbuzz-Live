# Twenty-minute code walkthrough

## Mock interview: try without notes first

Set a 20-minute timer. Use the local demo for interaction and the [verification log](VERIFICATION.md) for measurements. Tell the interviewer which one they are seeing. Keep the answers below folded until you have explained each decision in your own words.

| Clock | Interviewer prompt | Demonstrate |
| --- | --- | --- |
| 0–2 | What works for a guest? What did the coding assistant do? | Name one bug you reproduced, how you tested the fix and one limitation. |
| 2–5 | Why is the reference score 10/1 and not 8/1? Can two servers bowl at once? | Trace [bowl](../src/cricket.ts) and [advance](../src/db.ts) to the commit. |
| 5–9 | I missed 42–45 and 46 arrives as I reconnect. Now lose a notification. | Run `npm run replay` in a second terminal; explain each line before it appears. |
| 9–12 | My pick races a wide. I post it twice. Which transaction wins? | Show [the race test](../scripts/integration.mjs) and explain the difference between locking and uniqueness. |
| 12–16 | What if Gemini chooses the wrong over, invents a name, or fails during chat? | Show [the model tests](../src/ai.test.ts), then ask about a future winner. |
| 16–19 | Would a successful 50-viewer test prove 100,000 viewers work? | Calculate bandwidth, memory and reconnect pressure. Distinguish delivery delay from ball interval. |
| 19–20 | What would you change before a month-long evaluation? | Explain compute and storage limits, and which features degrade first. |

<details>
<summary>Check your answers and rehearse the follow-ups</summary>

- **Scoring:** eight events, six legal, eight batter runs plus two extras. PostgreSQL serializes the due check, state, immutable delivery data and award updates. An uncommitted write is not published.
- **Recovery:** register before reading the watermark, replay through 45, drain 46, then report ready at 46. A shared poll finds 47 even without a wakeup. A full browser restart can repeat reads, not runs.
- **Prediction:** the first transaction to lock the match decides whether the target is still open. A wide increments the event count, closing the market even without a legal ball. A unique key alone cannot reject a late first pick.
- **AI:** an allowed intent is not necessarily the right intent. Explicit over numbers must agree, names must match whole words and ambiguous players need clarification. The database supplies the figures. Missing moderation means 503 and no message. Reused wording is not a fresh generation.
- **Scale:** at about 600 bytes per delivery, 100,000 sockets imply about 60 MB per burst before overhead. Watch event-loop lag, buffered bytes and reconnect reads. A five-second pause between two stored events is different from taking five seconds to deliver a committed event.
- **Operations:** a health response alone does not show that the match is advancing. Compare two snapshots and inspect the [capacity table](DEPLOYMENT.md#january-capacity-check). Do not promise uninterrupted free hosting.

</details>

Use the loopback demo in [README](../README.md). Show the **test model** label. Do not describe it as a live Gemini run. Start the load probe in a second terminal against the demo with `npm run load -- http://127.0.0.1:3100` early; it needs about 100 seconds. Read in this order: src/cricket.ts → migration → src/db.ts → src/hub.ts → src/live.ts → src/routes.ts → src/limits.ts → src/ai.ts → src/Score.tsx and src/main.tsx → scripts/integration.mjs → scripts/load.mjs.

## 0–2 min • What did I build?

**Q: What can I do without logging in?** Watch a fictional five-over game, inspect the scorecard and rankings, and ask about this innings. A fan account adds one pick per over and moderated chat. Show the live chips changing. This is a simulator, not licensed cricket data. Explain which parts were AI-assisted and what you tested personally.

**Q: Why not static hosting?** Locally one Node HTTP server in src/server.ts owns Express, ws and timers. Vercel separates the simulator daemon from the HTTP and WebSocket function. The production frontend, API and socket share one origin. Simulation continues with zero tabs. PostgreSQL is the authority, not a browser or Redis.

## 2–5 min • How do I trust the score?

**Q: Where does a ball start?** Locally, tick in src/server.ts calls advance in src/db.ts. On Vercel, src/simulator.ts is a separate daemon that calls the same function. The transaction locks demo, checks due time and gives bowl in src/cricket.ts the previous state, seq + 1, sampled outcome and event timestamp. The scorer copies state; the caller supplies randomness and time. Replaying identical inputs reproduces the entire event. Show the two storage writes (balls and matches), innings upsert, settlement and COMMIT before publication.

**Q: What actually broke in production?** An HTTP function could freeze between taking the row lock and releasing it. Health stayed green but seq stopped at 64. PostgreSQL showed one idle transaction and eight waiting ticks. We moved routine work out of the function, bounded lock waits and idle transactions, then closed only the abandoned pre-write sessions. The very next seq was 65. Monitor progress, not just uptime.

**Q: Is 1.5 overs one and a half?** No, eleven legal deliveries. Trace 1, wide, 4, no-ball, dot, 2, wicket, 1: eight events, six legal, eight bat runs plus two extras = 10/1, 1.0, CRR 10.00. Show src/cricket.test.ts. A single swaps strike; at the end of the over they swap again. No-balls and wides affect seq and total but never consume a legal ball.

**Q: Why two identifiers?** A score resets; seq never does. In fixture two, global innings 3 displays as innings 1. A late pick for global innings 1 cannot apply to innings 3.

## 5–9 min • How does a fan get every missed ball before live ones?

**Q: I left at 41. We stored 42–45. Number 46 arrives during replay. What happens?**

1. Show useLive in src/live.ts: the saved public snapshot **includes** lastSeq=41. Reconnect with since=41, not the latest server score.
2. In src/hub.ts the connection handler puts the socket in peers with pending=[] **before** awaiting head(). Suppose H=45. through(45) asks history for 41 < seq ≤ 45, ascending, at most 256 per read. Each frame is its own JSON ball.
3. While the read yields, reconcile sees committed 46. It queues it because pending is not null. It may also see 42–45. The drain ignores seq ≤45, fills any gap from SQL and sends 46 once. With no await between the end of the drain and pending=null, JavaScript cannot interleave another publisher there. ready is not a ball. Next comes 47. If 46 had committed before reading H it could instead be part of the initial range; overlap is harmless.
4. The browser accepts only lastSeq+1 and replaces the absolute score. A gap forces another replay. Text patches use ballSeq and cannot move the cursor. A 250 ms shared database tail heals a missing publication. A dead process loses its sockets; replacement sockets replay from storage.
5. Open scripts/integration.mjs: the checkpoint callback writes during registration, watermark and drain, then a fourth commit has no wake-up. Contrast with scripts/load.mjs: 50 real sockets, wait for ready, take another cursor, compare 30 new deliveries against persisted history. The ten intentionally disconnected clients are measured separately. Show [results](VERIFICATION.md).

### Replay drill

Run `npm run replay` from the repository root after local setup. It resets **krik_test** only; don't run integration at the same time. The [experiment](../scripts/replay.mjs) uses real PostgreSQL writes and a real loopback socket. Predict the output before running it:

| Step | What the viewer receives | Why |
| --- | --- | --- |
| Return with 41 saved | 42, 43, 44, 45 | The database read stops at 45. |
| A write commits after that watermark | 46, then ready with cursor 46 | The hub buffered 46. Ready confirms progress; it adds no runs. |
| Commit 47 with no notification | 47 | The next shared poll reads the missing row. |
| Everyone leaves for 520 balls | Returning viewer gets 48 through 567; a new viewer at 567 gets no old balls | Each has a private replay range. Both see 568 live. |

**Thirty-second answer:** “The socket is just transport. PostgreSQL keeps the ordered record. I register the viewer before reading the high-water mark, replay through it, then drain newer events without a gap. The browser accepts only the next sequence number and replaces its score with the stored score. If the network drops, we may transmit a ball twice, but we never count its runs twice.”

**What if 269 disappears?** [The browser test](../scripts/browser.mjs) starts at 12 and drops 269. Seeing 270 tells the client to stop and reconnect at **268**, not 270. The server resends 269 onward. [The load test](../scripts/load.mjs) checks each viewer from their own last event, not a later REST cursor that could hide a loss.

## 9–12 min • Who is allowed to do what?

**Q: Can I add role=admin?** No. register takes its role argument from server code. Authenticated requests hash the opaque bearer and join the unexpired session to users. A missing token gives 401; a signed-in fan simulating gets 403. Open the concurrent requests in scripts/integration.mjs.

**Q: What if my pick races a wide?** Both operations lock the same row. Whichever holds the lock first determines the serialization order. A wide makes events nonzero, so the just-started market closes even at 0.0 overs. The unique key prevents duplicate picks but does not detect late ones. The score transaction computes the bucket from overRuns and updates only null awards. A played partial chase counts; an unplayed next over is void. Show the leaderboard.

**Q: Why can't a user switch replicas to evade moderation?** src/limits.ts locks one database row per room/fan and stores recent attempts. Sixth in ten seconds returns 429 and Retry-After. Chat goes through obvious abuse checks and a validated model decision before INSERT. On outage, return 503, not silent acceptance. The deterministic test provider is not equivalent to real moderation.

## 12–16 min • How do I stop the AI inventing statistics?

**Q: Trace “Who is the top scorer?”** Submit in [main.tsx](../src/main.tsx). [POST /ask](../src/routes.ts) validates length and applies the IP limit. [snapshot](../src/db.ts) reads match state and ordered fixture balls in one SQL statement. [ask](../src/ai.ts) screens unsupported questions. Gemini maps text to a typed intent such as {kind:"top"} in live mode; classify supplies it locally in test/off mode. The model cannot send SQL or write the answer. The server filters to this innings, lists both batters from each delivery, sums batRuns only for the striker, and returns everyone tied at the maximum. Extras stay out. In the integration fixture Arun Roy has six: 4 + 2, not the team's ten. Ask “Who will win tomorrow?” and show the refusal. Edit a question while its request is pending: a version counter keeps the previous response out of the new question. Classification can still misinterpret a question.

**Q: Can commentary delay a ball?** No model call is in the scoring transaction. In [ai.ts](../src/ai.ts), annotate fills safe slots with stored facts; a text patch changes one row, never the score. A new phrase is live, reuse is cached, and plain match text is fallback. In summarize the model can select only three distinct indexes into existing facts. Show the invalid-output and retry tests in [ai.test.ts](../src/ai.test.ts).

**Q: Why not ask Gemini on every delivery?** One request per 2.5 seconds would mean 34,560 calls per day before chat. [budget.ts](../src/budget.ts) counts attempts across processes before calling Google. Six-hour reuse by outcome and recaps only for recent viewers protect interactive calls. The daily app ceiling is not a quota promise. Show the [live checks](VERIFICATION.md), including what happened when Google returned 503.

## 16–19 min • What breaks first at 100,000 fans?

**Q: Is 50 clients proof of 100k?** No. The 598 B observed mean implies 59.8 MB per ball before overhead, every 2.5 s (~191 Mbit/s average). A hypothetical 20–60 KiB/socket takes about 1.9–5.7 GiB. A 4 GiB all-in-one VM may exhaust descriptors or memory first; even if tuned, one event loop sending 100k frames in a burst and TLS egress jeopardize one-second latency. No 100k or RAM measurement is claimed.

**Q: What would I change?** Measure RSS, fd usage, event-loop delay, send backlog, network, PG pool waits and end-to-end percentiles at increasing concurrency. A deploy can trigger 100k replay reads and snapshot queries. Use admission limits, jitter, bounded queues, shared immutable replay pages and staged reconnection. Distribute sockets over workers, pre-serialize shared events and keep a single logical DB writer. Redis wakeups are lossy; SQL replay remains necessary. Precompute ranks if summing all picks becomes expensive.

## 19–20 min • What is not proven?

**Q: What is still missing?** The public site and repository exist. One live test is not a guarantee of model accuracy or uptime. Fresh inference on every ball, continuous capacity through January and real-device push and microphone tests are not demonstrated. Explain that offline score caching is not an offline backend. Local test-model evidence is not live evidence.

## Fifteen fast follow-ups

1. **Why PostgreSQL rather than a process variable?** Locks and atomic state survive restarts and multiple nodes.
2. **Why pg with Prisma?** Versioned SQL deploys via Prisma; direct pg makes row locks and streaming reads explicit.
3. **What if COMMIT fails?** No normal publication; rollback or reconcile from durable state on ambiguous network failure.
4. **Can a message change a score?** No. Only ball frames advance sequence.
5. **Why not order by time?** Clocks can skew and timestamps tie. Sequence orders commits.
6. **Why a high-water mark?** To bound replay while new data keeps arriving.
7. **Can a slow viewer stall everyone?** No synchronous wait for each viewer; excessive queued bytes or pending events cause disconnection.
8. **What if a replay is huge?** Indexed keyset batches; no SQL OFFSET or full array on the server. Long client replays still cost CPU.
9. **Why not store the token offline?** A persistent public snapshot needs no credential. Session continuity across reload is traded for less exposure.
10. **Can a fan earn twice after restart?** Unique pick, conditional award and atomic score write prevent it.
11. **What about ranking ties?** Lower fan id first after equal cumulative points.
12. **Why not trust structured output alone?** Valid JSON can still lie. Code calculates statistics and fills permitted slots.
13. **What if chat is duplicated?** The HTTP response and socket event share a database id; the UI merges by id.
14. **Does Redis guarantee delivery?** No. Reconcile balls; reload side data on recovery.
15. **What does health mean?** HTTP is responding. Check status age, sequence progress, queue and failures for readiness.

## Three reproducible experiments

- Run `npm test -- src/cricket.test.ts`. Explain why removing the extra runs would make 8/1 instead of 10/1. Point to both assertions.
- Run `npm run integration` on the reserved database. Describe the row-lock queue and predict the late wide response (409) before reading the result. Compare the seven forced replay sequences.
- With `npm start` running use `npm run load`. While it runs, open a separate tab, go offline for ten seconds, reload Scorecard and reconnect. Distinguish browser behavior from the independently checked ten-socket replay.
