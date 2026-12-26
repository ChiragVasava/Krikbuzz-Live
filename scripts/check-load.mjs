// Run the real load command against a loopback fixture, never the deployed app.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { WebSocketServer } from "ws";

const server = createServer((req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify(
      req.url === "/api/time"
        ? { time: Date.now() }
        : [{ id: "demo", teams: ["Kochi Tides", "Jaipur Blaze"], lastSeq: 41 }],
    ),
  );
});
const sockets = new WebSocketServer({ server });
sockets.on("connection", (socket) => {
  socket.send(JSON.stringify({ type: "ready", seq: 41 }));
  if (sockets.clients.size !== 50) return;
  for (const peer of sockets.clients) {
    peer.send(JSON.stringify({ type: "ball", seq: 42, time: Date.now() }));
    peer.close(1013, "do not store server-supplied text");
  }
});

await mkdir("artifacts", { recursive: true });
const cwd = await mkdtemp("artifacts/load-check-");
try {
  const output = join(cwd, "artifacts/load.json");
  await mkdir(join(cwd, "artifacts"));
  await writeFile(output, JSON.stringify({ report: { status: "passed" } }));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const script = fileURLToPath(new URL("./load.mjs", import.meta.url));
  const origin = "http://127.0.0.1:" + server.address().port;
  await assert.rejects(
    promisify(execFile)(process.execPath, [script, origin], {
      cwd,
      timeout: 15000,
    }),
    { code: 1 },
  );
  const raw = await readFile(output, "utf8");
  const { report, records } = JSON.parse(raw);
  assert.equal(report.status, "failed");
  assert.equal(report.base, origin);
  assert.equal(report.start, 41);
  assert.equal(records.length, 50);
  assert.equal(new Set(records.map((e) => e.id)).size, 50);
  assert.equal(report.disconnects.length, 50);
  assert.ok(report.disconnects.every((e) => e.code === 1013 && e.last === 42));
  assert.ok(!raw.includes("server-supplied text"));
  console.log(
    "Forced disconnect replaced stale success and preserved partial evidence",
  );
} finally {
  for (const peer of sockets.clients) peer.terminate();
  sockets.close();
  server.close();
  await rm(cwd, { recursive: true, force: true });
}
