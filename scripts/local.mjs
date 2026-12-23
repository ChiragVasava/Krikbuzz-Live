import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { once } from "node:events";
import assert from "node:assert/strict";
export async function local(kind, port) {
  assert.ok(["test", "capture"].includes(kind));
  const u = new URL(process.env.DATABASE_URL);
  assert.equal(u.hostname, "127.0.0.1");
  assert.equal(u.port, "55439");
  assert.equal(u.pathname, "/krik");
  assert.equal(u.search, "");
  assert.equal(u.username, "kb");
  u.pathname = "/krik_" + kind;
  Object.assign(process.env, {
    DATABASE_URL: u.href,
    AI_MODE: "test",
    NODE_ENV: "test",
    PORT: String(port),
    REDIS_URL: "",
    VAPID_PUBLIC: "",
  });
  execFileSync(
    process.execPath,
    ["node_modules/prisma/build/index.js", "migrate", "deploy"],
    { stdio: "inherit" },
  );
  const store = await import("../src/db.ts");
  const { db } = store;
  // Only the fixed loopback test databases above can reach this statement.
  assert.equal(
    (await db.query("select current_database() as name")).rows[0].name,
    "krik_" + kind,
  );
  await db.query("truncate matches, users, limits, subscriptions, ai_calls, ai_phrases cascade");
  await store.seed();
  await store.seed();
  const base = "http://127.0.0.1:" + port;
  let server;
  async function start() {
    server = spawn(process.execPath, ["src/server.ts"], {
      stdio: ["ignore", "pipe", "inherit"],
    });
    await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(() => {
        throw Error("Server exited");
      }),
    ]);
    await sleep(200);
  }
  async function stop() {
    if (server?.exitCode === null && !server.killed) {
      server.kill();
      await once(server, "exit");
    }
  }
  process.on("exit", () => {
    if (server && !server.killed) server.kill();
  });
  return { base, store, start, stop };
}
