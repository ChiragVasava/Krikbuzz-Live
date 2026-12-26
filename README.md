# Krikbuzz Live

A five-over cricket match centre. Kochi Tides bat first against Jaipur Blaze. Watch without an account, then pick an over, compare points, chat or ask about the current innings. Fictional players and simulated deliveries, not a sports data feed.

**[Open Krikbuzz Live](https://krikbuzz-live-jade.vercel.app)** · [GitHub](https://github.com/ChiragVasava/Krikbuzz-Live) · [Evidence and exceptions](docs/VERIFICATION.md) · [Architecture](ARCHITECTURE.md) · [Operations](docs/DEPLOYMENT.md) · [20-minute walkthrough](docs/WALKTHROUGH.md).

The public build uses Vercel and Neon PostgreSQL. Try it in a private window: watch the feed, ask “Who is the top scorer?”, then sign up with a unique password to predict the next over. The hosted app uses **live Gemini** for question classification, moderation, commentary wording and highlight selection. Scores come from the match database. Do not put personal information in chat or questions. Free-tier limits can pause AI; scoring and replay do not depend on it.

During a chase, open **Scorecard** and select either team to compare batting and over totals. The header still shows the live chase. After an online visit, an offline reload uses the last saved scorecard. **Ask** covers the active innings, not the team selected for review. See the [timed mock interview](docs/WALKTHROUGH.md#mock-interview-try-without-notes-first) and [hosting limits](docs/DEPLOYMENT.md#january-capacity-check).

## Run on Windows PowerShell or Linux

Install Node 24 LTS with npm 11 and start Docker Desktop (Linux containers, Compose v2). Use npm.cmd/npx.cmd if PowerShell blocks script shims. For a new checkout only:

```sh
git clone https://github.com/ChiragVasava/Krikbuzz-Live.git
cd Krikbuzz-Live
```

**First run or repair:** from the folder containing [package.json](package.json), stop existing app processes with Ctrl+C, then run these in order:

```sh
npm run setup:local
npm run demo
```

Open **http://127.0.0.1:3100**. Leave this terminal open. For the regular server instead, press Ctrl+C and run **npm start** at the same path. Open **http://127.0.0.1:3000**. Both commands serve the built frontend, API and WebSocket; no separate Vite process is needed.

| Order | Command / entry point | What runs |
|---|---|---|
| 1 | [npm run setup:local](scripts/bootstrap.mjs) | Creates .env only if missing, restores dependencies from the lockfile, starts PostgreSQL, migrates and seeds krik, creates missing local databases and builds the UI. Preserves existing databases. No app server is left running. |
| 2a | [npm run demo](scripts/demo.mjs) | Migrates krik_demo and launches the app with a disposable fan and test model on 3100. Best for an offline-provider walkthrough, not a live AI submission. |
| 2b | [npm start](src/server.ts) | Alternative to 2a. Regular krik database on PostgreSQL port 55439; HTTP and WS on 3000. Defaults to AI off and fails closed for chat. |
| 3 | Ctrl+C, then optionally `docker compose stop db` | Stop the selected app, then PostgreSQL if finished. Keeps the volume. |

**Subsequent sessions:** start Docker Desktop, then run `docker compose up -d --wait db` and either `npm run demo` or `npm start`. Run `npm run build` after frontend edits. Use setup:local again after dependency or migration changes. Missing Express or Prisma means the local dependency installation is missing or incomplete, not that the database should be deleted. The generated node_modules and dist directories are intentionally not in Git. If createdb reports “already exists”, reuse that database.

### Manual alternative to setup:local (fresh checkout only)

```sh
npm ci
node scripts/setup.mjs
docker compose up -d --wait db
npm run migrate
npm run seed
npm run build
npm start
```

Open http://127.0.0.1:3000. For later starts run `docker compose up -d --wait db` then `npm start`. The seed also runs at boot; it won't rewind a match. The setup script exclusively creates an ignored .env with a random database password. Never regenerate it against an existing volume. For a dedicated external PostgreSQL 17 database, supply DATABASE_URL in .env instead of setup/Compose and run the same migration, seed, build and start commands. PORT defaults to 3000. For hot reload, run `npm run dev` alongside the backend; Vite proxies HTTP and WS. Offline shell requires the production build on localhost or HTTPS.

**Manual setup only:** create the demo database once if missing. Skip createdb after setup:local.

```sh
docker compose exec -T db createdb -U kb krik_demo
npm run demo
```

http://127.0.0.1:3100 · disposable fan **mira@example.invalid** / **local-fan-only**. Or create a new fan. On a public release always create a fresh fan with a unique password; no shared login. Sessions are memory-only on the page, expire server-side in 24 hours and are forgotten on reload. To provision a new admin set ADMIN_EMAIL and ADMIN_PASSWORD only for `npm run admin`, then remove them. No role upgrade through HTTP.

**Container alternative** after setup: stop host npm start, then `docker compose up -d --build` at http://127.0.0.1:3301. For two replicas use `docker compose --profile pair up -d --build` at http://127.0.0.1:3300; direct ports 3301/3302. Wait for healthy apps. Stop with `docker compose --profile pair stop`; keep the database volume. Do not mix host and Compose app processes on the same database: non-Redis side events won't propagate.

## Configuration and tests

See [.env.example](.env.example). AI_MODE=off is the default: factual lines, deterministic limited Ask and summary, **no unmoderated chat** (503; obvious abuse 422). Test mode requires NODE_ENV=test and binds loopback. Live mode requires GEMINI_KEY; GEMINI_MODEL defaults to gemini-3.5-flash-lite. AI_TIMEOUT defaults to 8000 ms. PostgreSQL shares app limits across workers: AI_RPM=10 and AI_RPD=400 per model. These are ceilings, not guaranteed provider quota. Do not enable on a continuous simulator without an approved budget. REDIS_URL enables fan-out, TRUST_PROXY is the exact trusted hop count, VAPID_PUBLIC/PRIVATE/CONTACT enable optional alerts. Only the public VAPID key is exposed. See [runbook](docs/DEPLOYMENT.md).

```sh
npm run lint
npm run typecheck
npm test
# Manual setup only: skip both createdb commands after setup:local
docker compose exec -T db createdb -U kb krik_test
docker compose exec -T db createdb -U kb krik_capture
npx playwright install chromium
npm run integration
npm run replay
npm run browser
npm run capture
npm run load -- http://127.0.0.1:3000
```

With npm run demo running, use node scripts/push-check.mjs to test the service worker in full Chromium via an injected event with no app page open. This does not test provider transport. Browser and capture commands use dist; run sequentially. Capture also needs ffmpeg and ffprobe with libvpx-vp9. Integration resets only krik_test, browser/capture only krik_capture, gated to the local Compose connection on 55439. Both launch isolated Node processes. Load requires the running app and takes about 100 s. `npm run pair` intentionally stops and restarts the local app replica; only run with the pair profile in **off** mode and no public traffic. It adds a fan and a real prediction. `npm run smoke` makes up to four live model calls, only after authorization. CI runs free quality and database gates.

### Check reconnect and feed reliability

After local setup, run **`npm run replay`** by itself. It uses the same isolated **krik_test** database as integration, resets that database, starts its own loopback WebSocket server and shuts it down. No paid service or model key is needed. Follow the [41 to 47 exercise](docs/WALKTHROUGH.md#replay-drill).

With the regular app running, `npm run load` tests 50 live viewers plus ten reconnects. For a read-only check of already stored balls, run `npm run audit:feed -- http://127.0.0.1:3000 500`. Replace the URL with the public origin for hosted evidence. This checks sequence, score changes and timing in recent history, **not** network latency. It exits nonzero for a gap above three seconds, including maintenance or time spent stopped. There is no need to leave it running.

The [load test](scripts/load.mjs) replaces the private `artifacts/load.json` at startup. Only count a result if the command exits zero and `report.status` is `passed`. A failed run records the phase, partial sample and observed disconnects (viewer ID, close code, last sequence and elapsed milliseconds). A hard interruption can leave `running`. Save a copy before another run. Run `node scripts/check-load.mjs` to reproduce the failure path with a loopback server and a separate temporary report.

## HTTP and WebSocket examples

Run in the browser console on the app origin. Use a disposable local fan; do not print tokens. To test login send the same credentials without name. Use an admin token only in a private operator client.

```js
const room = '/api/matches/demo';
const get = path => fetch(path).then(r => r.json());
const post = (path, body, token) => fetch(path, {
  method: 'POST', headers: {'Content-Type':'application/json',
    ...(token ? {Authorization:'Bearer '+token} : {})},
  body: JSON.stringify(body)
}).then(r => r.json());
await get('/api/health'); // exactly {status:"ok"}
const account = {email:crypto.randomUUID()+'@example.invalid', password:crypto.randomUUID(), name:'Visitor'};
await post('/api/auth/signup', account).then(x => x.user);
const {token,user} = await post('/api/auth/login', account);
const [m] = await get('/api/matches');
await get(room+'/balls?since='+Math.max(0,m.lastSeq-3));
const ws = new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws?matchId=demo&since='+m.lastSeq);
ws.onmessage = e => console.log(JSON.parse(e.data));
if (m.open) await post(room+'/predictions',{...m.open,bucket:'6-10'},token);
await get(room+'/leaderboard');
await post(room+'/chat',{text:'Nice over!'},token);
await post(room+'/ask',{question:'Who is the top scorer?'});
await post(room+'/simulate',{},token); // 403 for this fan; real advance for admin
ws.close();
```

Matches is an array with id, teams, score, open (nullable), lastSeq, updated and current fixture balls. History is {balls:[…]}; each ball includes type, seq, time (Unix ms), outcome, absolute score and open. WS also emits ready, leaderboard, commentary, summary and chat. Login/signup return {token,user:{id,name,role}}; picks return innings, over, bucket. Leaderboard is an ordered array of {fan,name,points}; chat returns {id,name,text,sent}; Ask returns {answer}. Additional reads: /api/time, /api/status and room + /chat, /summary, /predictions (bearer). POST /push under the room takes a browser subscription or just endpoint to remove. Errors use {error}: 400 validation, 401 auth, 403 role, 404 unknown resource, 409 conflict, 413 oversized, 422 abuse, 429 Retry-After, 503 moderation down.

## Status and AI disclosure

M1-M4: authentication, scoring, replay and predictions tested locally and on Vercel. M5-M6: live moderation, grounded Ask and generated wording verified on Vercel. Commentary reuses validated Gemini phrases by outcome; cached and fallback text are not fresh model calls. Chat fails closed if moderation is unavailable. M7: mobile layouts and offline reload tested. G1: Compose failover tested locally. G2: live three-highlight recap verified. Voice input was simulated; actual microphone and Web Push delivery remain unverified.

OpenAI Codex assisted with architecture, implementation, generated tests, debugging, interface inspection, evidence and documentation. Runtime AI is separate: Gemini chooses constrained wording, maps questions, moderates chat and selects highlights. Automated local suites use test doubles or off mode. Real production calls and limitations are documented in [verification](docs/VERIFICATION.md). Review the code before presenting it.
