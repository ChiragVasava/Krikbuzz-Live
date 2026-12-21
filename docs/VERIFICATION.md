# Local verification — 21 December 2026

**No public pass recorded.** Windows x64, Node 24.15.0, npm 11.12.1, Docker Desktop Linux containers, PostgreSQL 17.12, Redis 7.4, Playwright 1.66 Chromium, FFmpeg. Final scoring and load baseline 90e8048. Browser captures and pair profile also tested at 6d63b2c before the pure scoring refactor. Earlier pair and browser iterations ran from a working tree; the final single-process load run was clean. Local timestamps are not a hosted uptime guarantee.

| Requirement | Source / reproduction | Observed result and scope |
|---|---|---|
| Setup | README commands, .github/workflows/ci.yml | Fresh local Git clone of 90e8048 in sandbox temp, separate empty krik_release, npm ci (378 packages, 0 audit findings), migrate, seed twice, lint, 7 Vitest tests, build (includes strict tsc), start on 3218, health ok and seq 2 after 3.2 s. No editor problems. Vite warned that two lucide-react client directives were ignored. CI configured, not executed remotely. |
| M1 | src/routes.ts, scripts/integration.mjs; npm run integration | Signup ignores role, duplicate normalized email 409, invalid password/invalid/expired session 401, fan simulate 403, CLI-equivalent admin registration and successful simulate. No password hash returned. Test-model demo login separately exercised in Chromium. |
| M2 | src/cricket.ts, src/db.ts; npm test and npm run integration | Reference 10/1 in 1.0, eight events, extras, strike, all out, chase, tie and rollover passed. Recomputed runs/wickets/legal count from REST. Process restart at 9 retained seq and award. In a longer local sample of 231 events starting at 428, maximum adjacent interval 2565 ms. Intentional restarts excluded. |
| M3 | src/hub.ts, src/live.ts, scripts/load.mjs | See table below. Injected commits at registration, watermark and drain plus a commit without a wake-up: seven consecutive deliveries in order. Separate manual native WS and REST since=0 probes both reached 613 with no holes across batches. Invalid WS match/negative/text cursors closed 1008. |
| M4 | src/routes.ts, src/db.ts, src/cricket.test.ts | Six bucket edges including all nine distance combinations; 8 concurrent identical requests yielded 1 success + 7 conflicts. Lock held in test, wide queued before POST: 409. First no-ball lock also unit tested. Partial chase credited, future pick void, restart preserved points. Live rank event received. |
| M5 | src/limits.ts, src/ai.ts, scripts/browser.mjs | 5 concurrent messages passed and sixth 429 with retry guidance. Second user unaffected. Controlled clock rejects 9999 ms and allows 10000 ms, separate room keys isolated. Only one real room exists. English/contextual test-double and Hinglish filter rejections 422, six approved messages stored/received and rejected phrase absent. Off-mode chat manually checked 503, oversized Ask 413. No genuine classifier result yet. |
| M6 | src/ai.ts, src/ai.test.ts, npm run integration | Top scorer Arun Roy 6, score, boundaries, over, last delivery, player, rate, target and wickets checked, adversarial/unknown refusals. A held annotation worker for 2550 ms did not block the next scheduled delivery; it caught up with zero null lines. Tested ties, ambiguous names and wrong model arguments. Mocked malformed verdict, provider outage, abort timeout and invented line rejected. Capture DB had 128/128 test-source lines, off-mode sample 570 fallback rows. **Real AI coverage 0 verified**. Live latency, quotas, model quality, sustained slow-provider backlog and smoke pending. |
| M7 | src/Score.tsx, src/main.tsx, src/style.css; npm run browser and npm run capture | Production frontend against isolated test server. Two accounts, signup/login, wrong login, draft retained, picking and +10 outcome, chat, moderation/cooldown, grounded answer/refusal, disconnect, recovery. Four viewport widths had no document overflow. Mobile live axe scan returned zero violations; no unexpected console errors. Not a full screen-reader, keyboard or device audit. |
| Offline | public/sw.js, public/site.webmanifest, src/live.ts | Production bundle reloaded offline in Chromium at 768×1024, cached scorecard visible with offline badge and timestamp. Reconnected to live. Physical installation not verified. |
| G1 | compose.yaml, nginx.conf, scripts/pair.mjs; npm run pair | Local Docker profile: first proxy seq 716, both direct clients received 716–722 including stop of app and reconnect to second. Shared abuse budget, single successful pick and single 3-point award. No managed Redis or hosted replica test. |
| G2 | src/ai.ts summarize | All four completed innings in capture DB had exactly three stored highlights. Test selector only. Screenshot leaderboard includes prior summary. |
| Voice | src/main.tsx voice; npm run browser | Simulated browser SpeechRecognition produced editable text, submitted via Ask and handled refusal. Real microphone permission and recognition not verified. |
| Push | src/push.ts, public/sw.js | Implemented opt-in, subscription upsert/removal, VAPID, wicket tag, 404/410 cleanup. Full Playwright Chromium registered notification tag ball-999 with zero controlled clients using DevTools push injection (scripts/push-check.mjs). Headless shell returned no notifications. No VAPID or network delivery proof. Supported endpoints limited to allowlisted hosts. |
| Release | Dockerfile, docs/DEPLOYMENT.md | Compose built and ran locally. GitHub origin configured. No hosted app, real-provider spend, paid infrastructure, uptime check or submission. No five-day history claimed. |
| Startup repair | npm run setup:local, npm start, npm run demo | Reinstalled 378 packages, reused the existing Compose databases, migrated, seeded and built. Lint and 7 tests passed. Playwright saw the live score and REST seq advanced 1657→1659 on port 3000 and 641→643 on 3100. Stopped both app processes and checked both ports were free. |

## Dedicated 50-client gate

Command: `npm run load -- http://127.0.0.1:3000`. Source: ignored artifacts/load.json, 2026-12-21T07:41:16.658Z, 90e8048, dirty=false. Actual native clients wait for ready, then use a second snapshot cursor. History, not the union of socket observations, supplies the expected set. Clock offset from best of nine midpoint probes: 0 ms ±2 ms. Delay = receive + offset − event creation (includes DB commit).

| Window | Unique | Missing / duplicate / out of order / ≥1 s | p50 / p95 / p99 / max | Worst gap | Mean ball |
|---|---:|---:|---:|---:|---:|
| 826–855, 50 × 30 | 1,500 | 0 / 0 / 0 / 0 | 14 / 54 / 88 / 96 ms | 2,561 ms | 598 bytes |

Separate phase: 10 clients each missed 4 deliveries then received those 4 plus 3 live, exactly ordered (70 observations). Disconnected delay is not in the latency distribution. Early pre-feature slice: 1,500/1,500, max 24 ms; not a substitute for the final gate.

## Media and regression notes

Ignored artifacts/screenshots/: narrow.png (360×800), mobile.png (390×844), tablet.png (768×1024), desktop.png (1440×900), leaderboard.png, chat.png, answer.png, refusal.png and offline.png. artifacts/demo/krikbuzz-live.webm: 68.0 seconds, 1280×850, labelled local test model. FFprobe duration, FFmpeg decoded frames and Chromium playback checked. Do not publish raw recording inputs.

During development the test harness incorrectly assumed a random admin delivery was legal. Stored no-ball at seq 9 left 1.5 instead of 2.0 before the wide. The race now waits for legalBalls=12. Other fixes included the web-push ESM import, WS ping overload, hidden duplicate dialog error, speech error ordering and scrolling the recording to reveal rankings. The dependency override updates a transitive effect advisory. Review and rerun npm audit when updating Prisma.

## Still needed for public evaluation

The selected repository is [ChiragVasava/Krikbuzz-Live](https://github.com/ChiragVasava/Krikbuzz-Live). Review the code and choose an approved domain, host, region, budget and secret store. Configure Gemini and VAPID privately. Run the smoke, real-device opt-in tests, public contract and load gates, retest after deployment and monitor through the required date. The public competition form and attestations remain with the entrant.
