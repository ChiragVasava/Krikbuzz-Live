# Krikbuzz Live

A five-over cricket match centre. Kochi Tides bat first against Jaipur Blaze. Watch without an account, then pick an over, compare points, chat or ask about the current innings. Fictional players and simulated deliveries, not a sports data feed.

**Local release candidate.** Public repository and HTTPS origin: not published. [Evidence and exceptions](docs/VERIFICATION.md) · [Architecture](ARCHITECTURE.md) · [Operations](docs/DEPLOYMENT.md) · [20-minute walkthrough](docs/WALKTHROUGH.md).

## Run on Windows PowerShell or Linux

Node 24 LTS, npm 11, Docker with Compose v2 in Linux-container mode. Use npm.cmd/npx.cmd if PowerShell blocks script shims. Execute from the repository root. First setup only:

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

**Hands-on demo without paid calls** (separate loopback-only database, deterministic test model, not for release). After building, create the database once, then run:

```sh
docker compose exec -T db createdb -U kb krik_demo
npm run demo
```

http://127.0.0.1:3100 · disposable fan **mira@example.invalid** / **local-fan-only**. Or create a new fan. On a public release always create a fresh fan with a unique password; no shared login. Sessions are memory-only on the page, expire server-side in 24 hours and are forgotten on reload. To provision a new admin set ADMIN_EMAIL and ADMIN_PASSWORD only for `npm run admin`, then remove them. No role upgrade through HTTP.

**Container alternative** after setup: stop host npm start, then `docker compose up -d --build` at http://127.0.0.1:3301. For two replicas use `docker compose --profile pair up -d --build` at http://127.0.0.1:3300; direct ports 3301/3302. Wait for healthy apps. Stop with `docker compose --profile pair stop`; keep the database volume. Do not mix host and Compose app processes on the same database: non-Redis side events won't propagate.

## Configuration and tests

See [.env.example](.env.example). AI_MODE=off is the default: factual lines, deterministic limited Ask and summary, **no unmoderated chat** (503; obvious abuse 422). Test mode requires NODE_ENV=test and binds loopback. Live mode requires GEMINI_KEY; GEMINI_MODEL defaults to gemini-3.1-flash-lite, AI_TIMEOUT in milliseconds and AI_RPM shared via PostgreSQL. Do not enable on a continuous simulator without an approved budget. REDIS_URL enables fan-out, TRUST_PROXY is the exact trusted hop count, VAPID_PUBLIC/PRIVATE/CONTACT enable optional alerts. Only the public VAPID key is exposed. See [runbook](docs/DEPLOYMENT.md).

```sh
npm run lint
npm run typecheck
npm test
# One-time creation on this project's local Compose database
docker compose exec -T db createdb -U kb krik_test
docker compose exec -T db createdb -U kb krik_capture
npx playwright install chromium
npm run integration
npm run browser
npm run capture
npm run load -- http://127.0.0.1:3000
```

With npm run demo running, use node scripts/push-check.mjs to test the service worker in full Chromium via an injected event with no app page open. This does not test provider transport. Browser and capture commands use dist; run sequentially. Capture also needs ffmpeg and ffprobe with libvpx-vp9. Integration resets only krik_test, browser/capture only krik_capture, gated to the local Compose connection on 55439. Both launch isolated Node processes. Load requires the running app and takes about 100 s. `npm run pair` intentionally stops and restarts the local app replica; only run with the pair profile in **off** mode and no public traffic. It adds a fan and a real prediction. `npm run smoke` makes up to four live model calls, only after authorization. CI runs free quality and database gates.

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

M1–M4 local auth, scoring, replay and predictions; M5 chat and M6 grounded pipelines verified with test doubles only; M7 responsive views and offline reload locally exercised. G1 Compose failover locally tested; G2 three highlights tested without live generation. Voice uses editable browser speech input (mocked in tests); actual microphone and Web Push delivery unverified. No hosted claims. See verification for limitations.

OpenAI Codex assisted with architecture, implementation, generated tests, debugging, interface inspection, evidence and documentation. Runtime AI is separate: Gemini chooses constrained wording, maps questions, moderates chat and selects highlights. No Gemini calls were made during development. Test answers are not provider evidence. Review the code before presenting it.
