import express from "express";
import { createClient } from "redis";
import { ZodError, z } from "zod";
import { routes } from "./routes.ts";
import { worker, mode } from "./ai.ts";
import { notify } from "./push.ts";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  advance,
  db,
  head,
  history,
  snapshot,
  seed,
  listenForUpdates,
  sendUpdate,
} from "./db.ts";
import { cursor, hub } from "./hub.ts";
import { noteAudience } from "./budget.ts";
const hosted = process.env.VERCEL === "1";
if (!hosted) await seed();
const app = express(),
  server = createServer(app),
  live = await hub(server);
app.use(express.json({ limit: "8kb" }));
if (hosted) {
  app.set("trust proxy", 1);
  app.use((_, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
}
if (process.env.TRUST_PROXY)
  app.set(
    "trust proxy",
    z.coerce.number().int().positive().parse(process.env.TRUST_PROXY),
  );
const redis = process.env.REDIS_URL
  ? createClient({ url: process.env.REDIS_URL })
  : null;
const sub = redis?.duplicate();
if (redis && sub) {
  for (const client of [redis, sub])
    client.on("error", () => console.error("Redis unavailable"));
  await Promise.all([redis.connect(), sub.connect()]);
  await sub.subscribe("demo", (raw) => {
    const msg = JSON.parse(raw);
    if (msg.type === "wake") void live.reconcile();
    else live.broadcast(msg);
  });
}
const unlisten = hosted ? listenForUpdates(live.broadcast) : undefined;
async function publish(msg: unknown) {
  if (hosted) return sendUpdate(msg).catch(() => live.broadcast(msg));
  if (redis?.isReady)
    void redis
      .publish("demo", JSON.stringify(msg))
      .catch(() => live.broadcast(msg));
  else live.broadcast(msg);
}
async function tick(force = true) {
  const b = await advance(force);
  if (b) {
    void live.reconcile();
    if (redis?.isReady)
      void redis.publish("demo", '{"type":"wake"}').catch(() => {});
    void notify(b).catch(() => console.error("Push unavailable"));
  }
  return b;
}
// Only the persistent daemon should hold a session advisory lock on Vercel.
const jobs = hosted ? undefined : worker(publish);
const audience =
  mode === "live"
    ? setInterval(() => {
        if (live.hasViewers())
          void noteAudience().catch(() =>
            console.error("Audience check delayed"),
          );
      }, 15000)
    : undefined;
routes(app, publish, tick);
app.get("/api/health", (_, res) => res.json({ status: "ok" }));
app.get("/api/time", (_, res) => res.json({ time: Date.now() }));
app.get("/api/matches", async (_, res) => res.json([await snapshot()]));
app.get("/api/matches/demo/balls", async (req, res) => {
  let seq = cursor(req.query.since ?? "0");
  const high = await head();
  res.type("json").write('{"balls":[');
  let sep = "";
  while (seq < high && !res.destroyed) {
    const batch = await history(seq, high);
    if (!batch.length) throw Error("Missing history");
    seq = batch.at(-1)!.seq;
    if (!res.write(sep + JSON.stringify(batch).slice(1, -1)))
      await once(res, "drain", { signal: AbortSignal.timeout(15000) });
    sep = ",";
  }
  res.end("]}");
});
app.use("/api", (_, res) => res.status(404).json({ error: "Not found" }));
app.use(express.static("dist"));
const errors: express.ErrorRequestHandler = (err, req, res, _next) => {
  if (res.headersSent) return res.destroy();
  if (err instanceof ZodError)
    return res.status(400).json({
      error:
        "Check your input. Use a valid email and at least 8 password characters for accounts.",
    });
  if (err.code === "23505")
    return res
      .status(409)
      .json({ error: "Already registered or pick already locked." });
  if (err.retry) res.set("Retry-After", String(err.retry));
  const status = err.status || 500;
  res.status(status).json({
    error: err.type
      ? "Invalid JSON request"
      : status === 500
        ? "Temporarily unavailable"
        : err.message,
  });
};
app.use(errors);
let ticking = false;
const timer = setInterval(async () => {
  if (ticking) return;
  // The daemon owns normal ticks. A live socket can take over if it stalls.
  // Never start a background transaction on an idle serverless instance.
  if (hosted && (!live.hasViewers() || live.sinceDelivery() < 2700)) return;
  ticking = true;
  try {
    await tick(false);
  } catch {
    console.error("Tick delayed");
  } finally {
    ticking = false;
  }
}, 75);
export default server;
if (!hosted)
  server.listen(
    z.coerce
      .number()
      .int()
      .min(1)
      .max(65535)
      .parse(process.env.PORT || 3000),
    mode === "test" ? "127.0.0.1" : "0.0.0.0",
    () => console.log("Krikbuzz ready"),
  );
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    clearInterval(timer);
    clearInterval(jobs);
    clearInterval(audience);
    unlisten?.();
    live.close();
    sub?.destroy();
    redis?.destroy();
    server.close(() => void db.end());
  });
