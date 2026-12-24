# Architecture and invariants

```mermaid
flowchart LR
 UI[React + public score cache] <-->|HTTPS and WSS| Edge[TLS proxy]
 Edge --> A[Node: Express and ws]
 Edge -. optional .-> B[Second Node]
 A <-->|transactions and replay| DB[(PostgreSQL)]
 B <--> DB
 A <-->|wake and side events| Redis[(Redis)]
 B <--> Redis
 DB --> Worker[Pending lines / elected worker]
 Worker -->|validated lines and summaries| DB
 Worker --> LLM[Gemini]
 A -->|intent or moderation| LLM
 A -->|wicket| Push[Browser push service]
```

In local and Compose modes the worker is a timer in each server. Single-host mode needs no Redis. Vite builds static assets served on the same origin. Prisma CLI applies [SQL migrations](prisma/migrations/001_core/migration.sql); pg owns runtime transactions, not Prisma Client. The SQL is authoritative; the minimal Prisma schema is not a full reflection. Do not use db push or infer destructive schema changes from it.

**Vercel differs from the diagram.** The [function](api/server.mjs) hosts Express and native WebSockets, while the [daemon](src/simulator.ts) runs the clock and the commentary worker even without HTTP traffic. Both share direct Neon connections. Functions can freeze, so idle functions do not run scoring transactions. A connected viewer can trigger the same locked due-time check after 2.7 seconds of silence. Transactions use a 2 s lock timeout and 3 s idle-in-transaction timeout. The fallback cannot replace the daemon for no-viewer simulation or annotation. PostgreSQL LISTEN/NOTIFY replaces Redis for transient chat and annotation updates here; durable replay still reads the ball table. Reconnect refreshes side data.

## Cricket, identity and concurrency

- Only demo routes are exposed. The durable match row contains the last sequence, next due time and score JSON. Fixture = ceil(innings/2). Odd innings are Kochi, even Jaipur. Teams use array indexes and stable player slots; unique names in the seeded roster are the player identifiers for score aggregation. Balls reference innings and carry the post-delivery state, batting pair, bowler, bat/extra runs, wicket, legality and event time. An index supports current fixture reads and the PK (match, seq) supports replay.
- [cricket.ts](src/cricket.ts): five six-ball overs, ten wickets, chase ends on reaching first total + 1. Ties on level scores at exhaustion. Wides and no-balls add one without advancing legal count. No byes, bat runs on no-balls, free-hit rules, run-outs or weather; only bowled wickets, one designated opposing bowler per over. Odd runs and end-of-over swaps cancel if both occur. Run rate is zero before a legal ball. This is a simplified random simulation, not a full laws engine. End state stays until the next tick; the next fixture retains the sequence.
- [db.ts](src/db.ts) advance: timer checks every 75 ms with an in-process guard. SELECT FOR UPDATE on demo serializes writers, then the database clock gates due work (2450 ms plus polling/transaction overhead). Manual admin advance bypasses time only. Insert fixture, upsert innings, insert event, update match and settle within one transaction. No ball sent before COMMIT. If the process dies before commit, everything rolls back; after commit reconciliation finds the row. No model or network request inside that transaction.
- [routes.ts](src/routes.ts) stores normalized emails, Argon2id hashes and SHA-256 digests of random 256-bit bearer tokens with a 24-hour expiry. Role read from users each time. Login/signup IP limits and chat budgets use [limits.ts](src/limits.ts): lock one key, discard timestamps outside the window, reject or append atomically. Chat counts attempts including rejected messages. On network error the UI cannot assume the message was approved.
- Picks primary key = match, fixture, innings, one-based over, fan. The open market is the next over while deliveries are in progress, or the about-to-start over when events=0. A wide makes events positive. Insert rereads under the same lock as scoring. Include extras; complete overs and played terminal partial overs use 0–5, 6–10, 11+ with index distance 0/1/2 worth 10/3/0. Unplayed future picks are void. Nullable points on the pick itself are the award ledger; update only if unsettled. Rankings sum across all fixtures in demo, descending then fan id ascending, top 100 API/top ten UI. No reset.

## Reconnection

```mermaid
sequenceDiagram
 participant Fan
 participant Hub
 participant DB
 Fan->>Hub: since=41
 Hub->>Hub: register pending=[]
 Hub->>DB: read high watermark
 DB-->>Hub: H=45
 Hub->>DB: keyset (41,45]
 DB-->>Hub: shared tail also sees 46
 Hub->>Hub: buffer 46
 Hub-->>Fan: 42,43,44,45 separately
 Hub-->>Fan: 46 then ready
 Hub-->>Fan: live 47
```

[snapshot](src/db.ts) reads state and current fixture events in one SQL statement. [hub.ts](src/hub.ts) uses one shared tail per process. Redis wake-ups accelerate it; the 250 ms reconciliation timer is the safety net, not Redis delivery guarantees. Replay iterates batches of 256, retries gaps from storage, ignores overlaps and switches pending to null synchronously after draining. Live gaps close for retry. Heartbeats every 15 s; terminate at over 1 MiB queued or 512 pending deliveries. Replay slows above 256 KiB. Explicit since=0 is full history, not a normal page load. REST streams to a fixed high-water mark.

[live.ts](src/live.ts) saves snapshot and cursor together, never adds replay deltas to totals, discards duplicates and reconnects on gaps with capped exponential jitter. A stale timestamp (>6.5 s) triggers recovery. Browser and server clocks should be synchronized. Chat, rank, summary, delayed text and personal picks resync separately. Messages dedupe by id. Redis side events are best effort: a dropped chat/line may require reconnect; ball delivery is independently durable. [sw.js](public/sw.js) preloads shell assets only. Token stays in JS memory, never in Cache Storage or localStorage. Bump the shell version on releases.

**Why two cursors?** A peer cursor describes that viewer's last sent ball. A shared tail describes live deliveries checked for the current group of viewers. The first valid join starts the tail at the committed watermark, not at process startup. Older balls go only to viewers that requested them. After the last disconnect the tail is released. Outstanding reads check tail identity before publishing, so an old poll cannot leak work into a new group. Concurrent joins use the greater of their observed head and the active tail to cover reads that finish out of order.

During catch-up the browser applies every ball in memory and saves the complete scorecard every 256 frames, on interruption and at a matching ready cursor. Live updates save immediately. A tab killed between checkpoints repeats some reads, never adds the same runs twice. A temporary server failure (1013) preserves the cursor; invalid subscriptions (1008) cause a fresh snapshot.

## AI trust boundary

[ai.ts](src/ai.ts) uses a partial index on null lines as a durable queue. A PostgreSQL session lock elects one worker; it processes up to four committed balls at a time. Immediate text is factual. The worker asks Gemini for wording keyed by model and outcome, validates the direction of play and the three literal slots, then fills them with the actual bowler, striker and outcome. Only the first use of a new response is **live**. Subsequent uses are **cached**. Refresh after six hours; retain safe old wording on refresh failure, otherwise use **fallback**. **Test** is isolated. A conditional update persists one final line. A crash can repeat an inference, not duplicate a final row.

For an innings ending, Gemini selects three distinct indexes into computed facts only if a viewer was seen in the last 70 seconds. A shared timestamp, not a viewer identity, records activity. Without viewers or a usable decision the first three facts are stored instead.

[budget.ts](src/budget.ts) reserves each live attempt under a short transaction advisory lock before network I/O. Defaults per model: 10 per rolling minute and 400 per Pacific day. Background work stops at five total attempts in a minute. Lines and summaries each get at most 50 per day, leaving 300 of the app allowance for questions and moderation. A fast HTTP 5xx can retry once after 500 ms with a new reservation. Daily quota errors pause calls until Pacific midnight, other 429s for a minute. [Migration](prisma/migrations/002_ai_budget/migration.sql) stores attempts, elapsed times and outcome codes, not raw user prompts. Provider limits can be lower.

Ask receives natural language but returns only a schema-checked intent and arguments internally. The server renders a result from the active innings in one snapshot; player names must match roster data. No arbitrary SQL, model prose or user-supplied totals. Unsupported questions get a refusal. Classification can still choose the wrong supported statistic. Moderation needs a validated Boolean in live mode and fails closed. Only minimal facts or the relevant user text go to the provider; no bearer token. Review provider retention and consent before public use.

## Capacity: estimates, not a load claim

Local observations: mean encoded ball 598 B; 370 rows occupied ~1,394 B/ball with indexes (small sample). 34,560 balls/day at 2.5 s = 1,451,520 in 42 days, roughly 2.0 GB for balls alone. Allow 10+ GB for chat, WAL, picks, backups and index churn; monitor actual disk. A continuous viewer receives ~0.87 GB of balls over 42 days before TLS, text and chat. 100k concurrent fans imply 59.8 MB bursts, 23.92 MB/s (~191 Mbit/s) average and ~87 TB over that period for balls alone. At 20–60 KiB per socket, 1.9–5.7 GiB before application, kernel, proxy and DB costs. File descriptors, memory and event-loop fan-out on a small VM likely fail before 0.4 scoring writes/sec. A 100k reconnect wave multiplies snapshots, keyset reads and authentication. Unbounded chat fan-out can dominate everything.

Measure RSS, file descriptors, event-loop delay percentiles, per-peer backlog, egress, lock wait, query latency, pool depth and client timestamps under staged load. Scale out TLS and socket workers; budget connections, pre-serialize once, partition rooms, cache immutable replay pages, jitter and throttle admission, batch nonessential updates and materialize rankings. Move durable side events to an outbox if required. Keep single logical scoring ownership in PostgreSQL. No claim of 100k testing.

References: [PostgreSQL locks](https://www.postgresql.org/docs/current/explicit-locking.html), [ws](https://github.com/websockets/ws), [Redis delivery](https://redis.io/docs/latest/develop/pubsub/), [OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Prisma transactions](https://www.prisma.io/docs/orm/prisma-client/queries/transactions), [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output).
