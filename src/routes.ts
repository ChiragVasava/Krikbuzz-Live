import express from "express";
import { z } from "zod";
import argon from "argon2";
import { randomBytes, createHash } from "node:crypto";
import { db, transaction, snapshot, board } from "./db.ts";
import { fail, limit } from "./limits.ts";
import { buckets, open, type Ball } from "./cricket.ts";
import { mode, metrics, moderate, ask, aiStatus } from "./ai.ts";
import { subscribe } from "./push.ts";
const digest = (t: string) => createHash("sha256").update(t).digest("hex");
const field = (max: number) =>
  z.string().normalize("NFKC").trim().min(1).max(max);
const credentials = z.object({
  email: field(254).toLowerCase().email(),
  password: z.string().min(8).max(128),
});
const signup = credentials.extend({ name: field(30) });
export async function register(body: unknown, role = "fan") {
  const { email, password, name } = signup.parse(body);
  const hash = await argon.hash(password, { type: argon.argon2id });
  return (
    await db.query(
      "insert into users(email,name,hash,role) values($1,$2,$3,$4) returning id,name,role",
      [email, name, hash, role],
    )
  ).rows[0];
}
async function user(req: express.Request) {
  const token = req.get("Authorization")?.match(/^Bearer (\S+)$/)?.[1];
  if (!token) fail(401, "Sign in to continue.");
  const r = await db.query(
    "select id,name,role from sessions join users on fan=id where digest=$1 and expires>now()",
    [digest(token)],
  );
  return r.rows[0] ?? fail(401, "Session expired. Sign in again.");
}
export function routes(
  app: express.Express,
  publish: (data: unknown) => void,
  tick: () => Promise<Ball | undefined>,
) {
  app.get("/api/status", async (_, res) => {
    const m = await snapshot();
    res.json({
      mode,
      ai: await aiStatus(),
      metrics,
      ageMs: Date.now() - m.updated,
      vapid: process.env.VAPID_PUBLIC || null,
    });
  });
  for (const action of ["signup", "login"])
    app.post("/api/auth/" + action, async (req, res) => {
      await limit(action + req.ip, 15, 60000);
      const { email, password } = credentials.parse(req.body);
      let fan;
      if (action === "signup") fan = await register(req.body);
      else {
        const record = (
          await db.query("select * from users where email=$1", [email])
        ).rows[0];
        if (!record || !(await argon.verify(record.hash, password)))
          fail(401, "Incorrect email or password.");
        fan = { id: record.id, name: record.name, role: record.role };
      }
      const token = randomBytes(32).toString("hex");
      await db.query(
        "insert into sessions values($1,$2,now()+interval '24 hours')",
        [digest(token), fan.id],
      );
      res.json({ token, user: fan });
    });
  const api = express.Router();
  app.use("/api/matches/demo", api);
  api.post("/simulate", async (req, res) => {
    if ((await user(req)).role !== "admin") fail(403, "Admin only.");
    res.json(await tick());
  });
  api.get("/leaderboard", async (_, res) => res.json(await board()));
  api.get("/predictions", async (req, res) => {
    const fan = await user(req);
    res.json(
      (
        await db.query(
          "select *,over_no as over from picks where match='demo' and fan=$1 order by innings desc,over_no desc limit 12",
          [fan.id],
        )
      ).rows,
    );
  });
  api.post("/predictions", async (req, res) => {
    const fan = await user(req);
    const { innings, over, bucket } = z
      .object({
        innings: z.number().int().positive(),
        over: z.number().int().min(1).max(5),
        bucket: z.enum(buckets),
      })
      .parse(req.body);
    await transaction(async (c) => {
      const target = open(
        (await c.query("select state from matches where id='demo' for update"))
          .rows[0].state,
      );
      if (!target || target.innings !== innings || target.over !== over)
        fail(409, "That over is locked.");
      await c.query(
        "insert into picks(match,fixture,innings,over_no,fan,bucket) values('demo',$1,$2,$3,$4,$5)",
        [target.fixture, innings, over, fan.id, bucket],
      );
    });
    res.json({ innings, over, bucket });
  });
  api.get("/chat", async (_, res) =>
    res.json(
      (
        await db.query(
          "select chat.id,name,body as text,sent from chat join users on users.id=fan where match='demo' order by chat.id desc limit 50",
        )
      ).rows.reverse(),
    ),
  );
  api.post("/chat", async (req, res) => {
    const fan = await user(req);
    const text = field(280).parse(req.body?.text).replace(/\s+/g, " ");
    await limit("chat:demo:" + fan.id);
    await moderate(text);
    const msg = {
      ...(
        await db.query(
          "insert into chat(match,fan,body) values('demo',$1,$2) returning id,sent",
          [fan.id, text],
        )
      ).rows[0],
      name: fan.name,
      text,
    };
    await publish({ type: "chat", msg });
    res.json(msg);
  });
  api.post("/ask", async (req, res) => {
    const q = field(240).parse(req.body?.question);
    await limit("ask:" + req.ip, 20, 60000);
    res.json({ answer: await ask(q, await snapshot()) });
  });
  api.get("/summary", async (_, res) =>
    res.json(
      (
        await db.query(
          "select summary from innings where match='demo' and summary is not null order by innings desc limit 1",
        )
      ).rows[0]?.summary ?? null,
    ),
  );
  api.post("/push", async (req, res) => {
    await limit("push:" + req.ip);
    await subscribe(req.body);
    res.json({ status: "ok" });
  });
}
