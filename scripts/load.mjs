import { writeFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import assert from "node:assert/strict";
const base = process.argv[2] || "http://127.0.0.1:3000";
const clients = Array.from({ length: 50 }, (_, id) => ({ id, events: [] }));
const report = {
  base: new URL(base).origin,
  date: new Date(),
  node: process.version,
  os: process.platform,
  commit: execSync(
    "git rev-parse --short HEAD 2> " +
      (process.platform === "win32" ? "NUL" : "/dev/null") +
      " || echo initial",
  )
    .toString()
    .trim(),
  dirty: !!execSync("git status --porcelain").length,
  disconnects: [],
};
let phase = "setup";
let records;
function sample() {
  return clients.flatMap((c) =>
    c.events.filter((e) => e.seq > report.start && e.seq <= report.start + 30),
  );
}
function save(status) {
  writeFileSync(
    "artifacts/load.json",
    JSON.stringify({
      report: { ...report, phase, status },
      records: records ?? sample(),
    }),
  );
}
mkdirSync("artifacts", { recursive: true });
save("running");
// An assertion, timeout or connection error must not leave yesterday's pass.
process.on("exit", (code) => {
  if (code !== 0 || phase !== "complete") save("failed");
});

// Retry transport failures on read-only control requests only. Never replace
// a measured socket or discard a delayed delivery from the sample.
async function get(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(base + "/api/" + path, {
        signal: AbortSignal.timeout(12000),
      });
      assert.equal(response.status, 200, path);
      return await response.json();
    } catch (err) {
      if (attempt === 3 || err instanceof assert.AssertionError) throw err;
      console.warn("Retry GET", path, err.cause?.code || err.name);
      await sleep(500);
    }
  }
}
const now = async () => (await get("matches"))[0].lastSeq;
const [project] = await get("matches");
assert.equal(project.id, "demo");
assert.deepEqual(project.teams, ["Kochi Tides", "Jaipur Blaze"]);
const probes = [];
for (let i = 0; i < 9; i++) {
  const t = Date.now(),
    { time } = await get("time"),
    end = Date.now();
  probes.push({ offset: time - (t + end) / 2, error: (end - t) / 2 + 1 });
}
const { offset, error } = probes.sort((a, b) => a.error - b.error)[0];

function connect(c, since) {
  return new Promise((resolve, reject) => {
    const opened = Date.now();
    const ws = (c.ws = new WebSocket(
      base.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + since,
    ));
    ws.onerror = () => reject(Error("Socket failed: " + c.id));
    ws.onclose = (event) => {
      const last = c.events.at(-1)?.seq ?? since;
      reject(Error(`Socket ${c.id} closed before ready: ${event.code}`));
      if (!c.closing && c.ws === ws) {
        c.disconnected = true;
        report.disconnects.push({
          id: c.id,
          code: event.code,
          last,
          phase,
          elapsedMs: Date.now() - opened,
        });
        console.warn("Unexpected close", c.id, event.code, "after", last);
      }
    };
    c.closing = false;
    c.disconnected = false;
    ws.onmessage = (e) => {
      const received = Date.now(),
        b = JSON.parse(e.data);
      if (b.type === "ready") {
        const applied = c.events.at(-1)?.seq ?? since;
        if (b.seq !== applied) reject(Error("Wrong ready cursor for " + c.id));
        else resolve(b.seq);
      }
      if (b.type === "ball")
        c.events.push({
          id: c.id,
          seq: b.seq,
          time: b.time,
          received,
          bytes: Buffer.byteLength(e.data),
        });
    };
  });
}
const deadline = setTimeout(() => {
  console.error("timeout");
  process.exit(1);
}, 210000);
phase = "connect";
const initial = await now();
for (let i = 0; i < clients.length; i += 10)
  await Promise.all(clients.slice(i, i + 10).map((c) => connect(c, initial)));
const start = await now();
report.start = start;
phase = "measure";
console.log("50 sockets ready, starting after", start);
async function until(n) {
  // Use connected viewers as a progress signal, not as the expected event set.
  // REST history below remains the independent source of truth.
  while (!clients.some((c) => (c.events.at(-1)?.seq ?? 0) >= n)) {
    assert.ok(
      // CLOSING sockets still have a close event (and its code) to deliver.
      clients.some((c) => !c.closing && !c.disconnected),
      "All sockets closed",
    );
    await sleep(100);
  }
  await sleep(1100);
}
await until(start + 30);
const expected = (await get("matches/demo/balls?since=" + start)).balls.slice(
  0,
  30,
);
assert.deepEqual(
  expected.map((b) => b.seq),
  Array.from({ length: 30 }, (_, i) => start + i + 1),
);
// Freeze the sample before the replay viewers reset their logs.
records = sample();
const times = records
  .map((e) => e.received + offset - e.time)
  .sort((a, b) => a - b);
const unique = new Set(records.map((e) => e.id + ":" + e.seq)).size;
const p = (n) => times[Math.ceil((times.length * n) / 100) - 1];
Object.assign(report, {
  unique,
  missing: 1500 - unique,
  duplicate: records.length - unique,
  outOfOrder: records.filter(
    (e, i) => i && records[i - 1].id === e.id && records[i - 1].seq > e.seq,
  ).length,
  late: times.filter((t) => t >= 1000).length,
  p50: p(50),
  p95: p(95),
  p99: p(99),
  max: p(100),
  offset,
  error,
  worstGap: Math.max(
    ...expected.slice(1).map((b, i) => b.time - expected[i].time),
  ),
  bytes: Math.round(
    records.reduce((sum, r) => sum + r.bytes, 0) / records.length,
  ),
});
console.log(report);
phase = "replay";
const subset = clients.slice(0, 10);
for (const c of subset) {
  c.closing = true;
  // Freeze each viewer's actual last applied event. A later REST snapshot
  // can already include a delivery that this viewer still needs to replay.
  c.ws.onmessage = null;
  c.ws.close();
  c.last = c.events.at(-1)?.seq ?? initial;
  c.events = [];
}
const cut = await now();
await until(cut + 4);
const watermarks = await Promise.all(subset.map((c) => connect(c, c.last)));
const rejoined = await now();
await until(rejoined + 3);
for (const c of clients) {
  c.closing = true;
  c.ws.close();
}
const firstCursor = Math.min(...subset.map((c) => c.last));
const seqs = (await get("matches/demo/balls?since=" + firstCursor)).balls
  .map((b) => b.seq)
  .filter((n) => n <= rejoined + 3);
assert.deepEqual(
  seqs,
  Array.from(
    { length: rejoined + 3 - firstCursor },
    (_, i) => firstCursor + i + 1,
  ),
);
const missed = subset.map((c, i) => watermarks[i] - c.last);
for (const [i, c] of subset.entries()) {
  assert.ok(missed[i] >= 4 && watermarks[i] <= rejoined);
  assert.deepEqual(
    c.events.filter((e) => e.seq <= rejoined + 3).map((e) => e.seq),
    seqs.filter((seq) => seq > c.last),
  );
}
report.replay = {
  clients: 10,
  missed: Math.min(...missed),
  maxMissed: Math.max(...missed),
  live: 3,
};
console.log(report.replay);
phase = "validate";
assert.equal(report.disconnects.length, 0, "Unexpected socket closure");
clearTimeout(deadline);
assert.equal(
  report.missing + report.duplicate + report.outOfOrder + report.late,
  0,
);
assert.ok(report.worstGap <= 3000);
assert.ok(report.max + error < 1000, "Clock uncertainty: inconclusive");
phase = "complete";
save("passed");
