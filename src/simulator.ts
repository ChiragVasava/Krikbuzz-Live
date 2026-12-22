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
while (!stopping) {
  try {
    const ball = await advance();
    if (ball) {
      void notify(ball).catch(() => console.error("Push unavailable"));
      await sleep(2450);
    } else {
      await sleep(180);
    }
  } catch (err) {
    console.error(
      "Simulator waiting for database",
      (err as { code?: string }).code,
    );
    await sleep(1000);
  }
}
clearInterval(jobs);
await db.end();
