// Vercel function instances can freeze between requests. The daemon has
// no HTTP listener and shares the same transactional due check as the API.
import { setTimeout as sleep } from "node:timers/promises";
import { advance, db, sendUpdate } from "./db.ts";
import { worker } from "./ai.ts";
import { notify } from "./push.ts";

let stopping = false;
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    stopping = true;
  });
}
const jobs = worker(
  (msg) => {
    void sendUpdate(msg).catch(() => console.error("Update delayed"));
  },
  undefined,
  1250,
);
console.log("Simulator started");
let failures = 0;
let previous: { seq: number; time: number } | undefined;
while (!stopping) {
  const started = Date.now();
  try {
    const ball = await advance();
    failures = 0;
    if (ball) {
      if (
        previous &&
        ball.seq === previous.seq + 1 &&
        ball.time - previous.time > 3000
      ) {
        console.warn("Late delivery", {
          seq: ball.seq,
          gapMs: ball.time - previous.time,
          beforeAttemptMs: started - previous.time,
          acquisitionMs: ball.time - started,
        });
      }
      previous = ball;
      void notify(ball).catch(() => console.error("Push unavailable"));
      // Don't add slow settlement or COMMIT time to the next interval.
      // The locked database due check remains authoritative if we wake early.
      await sleep(Math.max(0, ball.time + 2470 - Date.now()));
    } else {
      await sleep(180);
    }
  } catch (err) {
    console.error(
      "Simulator waiting for database",
      (err as { code?: string }).code,
    );
    // One short retry for a transient failure, then back off during outages.
    await sleep(++failures === 1 ? 180 : 1000);
  }
}
clearInterval(jobs);
await db.end();
