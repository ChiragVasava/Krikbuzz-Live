// Keep deterministic moderation and disposable credentials out of the real match.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.host, "127.0.0.1:55439");
assert.equal(url.pathname, "/krik");
assert.equal(url.search, "");
url.pathname = "/krik_demo";
Object.assign(process.env, {
  DATABASE_URL: url.href,
  AI_MODE: "test",
  NODE_ENV: "test",
  PORT: "3100",
  REDIS_URL: "",
  VAPID_PUBLIC: "",
});
execFileSync(
  process.execPath,
  ["node_modules/prisma/build/index.js", "migrate", "deploy"],
  { stdio: "inherit" },
);
const { register } = await import("../src/routes.ts");
try {
  await register({
    name: "Mira",
    email: "mira@example.invalid",
    password: "local-fan-only",
  });
} catch (e) {
  if (e.code !== "23505") throw e;
}
console.log("Local test model only: http://127.0.0.1:3100");
await import("../src/server.ts");
