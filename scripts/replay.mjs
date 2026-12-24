// Run alone: local() only resets the isolated loopback krik_test database.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import { local } from "./local.mjs";

const { store } = await local("test", 3213);
const { db, advance, head } = store;
const { hub } = await import("../src/hub.ts");
const server = createServer();
server.listen(0, "127.0.0.1");
await once(server, "listening");
const url =
  "ws://127.0.0.1:" + server.address().port + "/ws?matchId=demo&since=";
async function until(condition) {
  const deadline = Date.now() + 10000;
  while (!condition()) {
    assert(Date.now() < deadline, "Replay timed out");
    await sleep(20);
  }
}
function join(since) {
  const ws = new WebSocket(url + since);
  const frames = [];
  ws.onmessage = (e) => frames.push(JSON.parse(e.data));
  return {
    ws,
    frames,
    ready: () => frames.some((f) => f.type === "ready"),
    balls: () => frames.filter((f) => f.type === "ball").map((f) => f.seq),
  };
}
let inject = true,
  unavailable = false;
const stream = hub(server, async (phase) => {
  if (unavailable) throw Error("temporary history outage");
  if (phase === "watermark" && inject) {
    inject = false;
    assert.equal(await head(), 45);
    await advance(true, 2);
    await stream.reconcile();
  }
});
try {
  for (let i = 1; i <= 45; i++) await advance(true, 1);
  const fan = join(41);
  await until(fan.ready);
  assert.deepEqual(fan.balls(), [42, 43, 44, 45, 46]);
  assert.equal(fan.frames.find((f) => f.type === "ready").seq, 46);
  await advance(true, 4); // No wakeup. The poll must recover this commit.
  await until(() => fan.balls().includes(47));
  assert.deepEqual(fan.balls(), [42, 43, 44, 45, 46, 47]);
  console.log(
    "since=41 | replay 42-45 | buffered 46 | ready 46 | poll recovered 47",
  );
  fan.ws.close();
  await until(() => !stream.hasViewers());
  async function closeCode(cursor) {
    const { ws } = join(cursor);
    const [event] = await once(ws, "close", {
      signal: AbortSignal.timeout(5000),
    });
    return event.code;
  }
  assert.equal(await closeCode(-1), 1008);
  assert.equal(await closeCode(48), 1008);
  unavailable = true;
  assert.equal(await closeCode(47), 1013);
  unavailable = false;
  await until(() => !stream.hasViewers());
  console.log("Invalid and future cursors: 1008; temporary failure: 1013");

  // A dormant function can wake up far behind. Old over boundaries must
  // not trigger a burst of leaderboard broadcasts to returning spectators.
  for (let i = 0; i < 520; i++) await advance(true, 1);
  const current = await head();
  const fresh = join(current),
    returning = join(47);
  await until(() => fresh.ready() && returning.ready());
  await stream.reconcile();
  await sleep(300);
  const expected = (
    await db.query(
      "select seq from balls where match='demo' and seq>47 order by seq",
    )
  ).rows.map((r) => r.seq);
  assert.equal(expected.length, 520);
  assert.deepEqual(returning.balls(), expected);
  assert.deepEqual(fresh.balls(), []);
  assert.equal(
    fresh.frames.filter((f) => f.type === "leaderboard").length,
    0,
    "Dormant hub rebroadcast historical over boundaries",
  );
  await advance(true, 1);
  await until(() => fresh.balls().length && returning.balls().length > 520);
  assert.deepEqual(fresh.balls(), [current + 1]);
  assert.deepEqual(returning.balls(), [...expected, current + 1]);
  console.log(
    "520 missed across three pages; no stale broadcasts; both peers live at",
    current + 1,
  );
} finally {
  stream.close();
  server.close();
  await db.end();
}
