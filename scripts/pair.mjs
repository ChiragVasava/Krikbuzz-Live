import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const origin = (p) => "http://127.0.0.1:" + p + "/api";
async function get(port, path, body, token) {
  const r = await fetch(origin(port) + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return [r.status, await r.json()];
}
const snapshot = async () => (await get(3302, "/matches"))[1][0];
const sockets = [];
function join(port, seq, rows) {
  const ws = new WebSocket(
    "ws://127.0.0.1:" + port + "/ws?matchId=demo&since=" + seq,
  );
  sockets.push(ws);
  ws.onmessage = (e) => {
    const b = JSON.parse(e.data);
    if (b.type === "ball") rows.push(b.seq);
  };
}
const room = "/matches/demo";
const { token } = (
  await get(3301, "/auth/signup", {
    email: randomUUID() + "@example.invalid",
    password: randomUUID(),
    name: "Pair probe",
  })
)[1];
assert.ok(token);
const statuses = await Promise.all(
  Array.from({ length: 6 }, (_, i) =>
    get(3301 + (i % 2), room + "/chat", { text: "idiot" }, token).then(
      (r) => r[0],
    ),
  ),
);
assert.deepEqual(statuses.sort(), [422, 422, 422, 422, 422, 429]);
let m = await snapshot();
while (!m.open || m.score.team || m.score.legalBalls > 16 || m.score.ended) {
  await sleep(1100);
  m = await snapshot();
}
const picks = await Promise.all(
  [3301, 3302].map((port) =>
    get(port, room + "/predictions", { ...m.open, bucket: "6-10" }, token).then(
      (r) => r[0],
    ),
  ),
);
assert.deepEqual(picks.sort(), [200, 409]);
const a = [],
  b = [],
  proxy = [];
join(3301, m.lastSeq, a);
join(3302, m.lastSeq, b);
join(3300, m.lastSeq, proxy);
const compose = (cmd) =>
  execFileSync("docker", ["compose", "--profile", "pair", cmd, "app"], {
    stdio: "inherit",
  });
try {
  await sleep(6500);
  assert.ok(a.length >= 2);
  compose("stop");
  await sleep(5600);
  join(3302, a.at(-1), a);
  await sleep(5800);
  const high = (await snapshot()).lastSeq;
  const expected = (
    await get(3302, room + "/balls?since=" + m.lastSeq)
  )[1].balls.filter((x) => x.seq <= high);
  for (const rows of [a, b])
    assert.deepEqual(
      rows.filter((x) => x <= high),
      expected.map((x) => x.seq),
    );
  assert.equal(proxy[0], m.lastSeq + 1);
  assert.ok(
    expected.slice(1).every((x, i) => x.time - expected[i].time >= 2400),
  );
  console.log("failover", a, b, "proxy first", proxy[0]);
} finally {
  compose("start");
  for (const ws of sockets) ws.close();
}
for (let i = 0; i < 50; i++) {
  const [pick] = (await get(3302, room + "/predictions", null, token))[1];
  if (pick.points !== null) {
    const rows = (await get(3302, room + "/leaderboard"))[1];
    assert.equal(rows.find((x) => x.fan === pick.fan).points, pick.points);
    console.log("shared limit, unique pick, single award", pick.points);
    process.exit(0);
  }
  await sleep(1000);
}
throw Error("No settlement");
