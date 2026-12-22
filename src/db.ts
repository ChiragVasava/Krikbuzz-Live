import pg from "pg";
import {
  bowl,
  sampleOutcome,
  open,
  teams,
  start,
  players,
  award,
  type Ball,
  type Snapshot,
} from "./cricket.ts";
if (!process.env.DATABASE_URL) throw Error("Set DATABASE_URL");
// A session advisory lock must not cross a transaction-mode pooler.
const database = new URL(
  (process.env.VERCEL === "1" && process.env.DATABASE_URL_UNPOOLED) ||
    process.env.DATABASE_URL,
);
if (database.hostname.endsWith(".neon.tech")) {
  database.hostname = database.hostname.replace("-pooler.", ".");
  database.searchParams.set("sslmode", "verify-full");
}
export const db = new pg.Pool({
  connectionString: database.href,
  max: process.env.VERCEL ? 6 : 20,
  connectionTimeoutMillis: 10000,
});
db.on("error", () => console.error("Database connection lost"));
// Only ancillary events travel here. The durable ball stream always uses
// history(), so a dropped notification can never create a scoring gap.
export async function sendUpdate(message: unknown) {
  await db.query("select pg_notify('krik_updates', $1)", [
    JSON.stringify(message),
  ]);
}
export function listenForUpdates(receive: (message: unknown) => void) {
  let stopped = false;
  let client: pg.Client;
  let retry: NodeJS.Timeout;
  function connect() {
    client = new pg.Client({
      connectionString: database.href,
      connectionTimeoutMillis: 10000,
    });
    client.on("notification", ({ payload }) => {
      if (payload) {
        try {
          receive(JSON.parse(payload));
        } catch {
          console.error("Invalid match update");
        }
      }
    });
    client.on("error", () => console.error("Update connection lost"));
    client.once("end", () => {
      if (!stopped) retry = setTimeout(connect, 3000);
    });
    void client
      .connect()
      .then(() => client.query("listen krik_updates"))
      .catch(() => client.end());
  }
  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    void client.end();
  };
}
export async function transaction<T>(work: (c: pg.PoolClient) => Promise<T>) {
  const c = await db.connect();
  try {
    // A suspended function must not leave a match row locked indefinitely.
    await c.query(
      "BEGIN; SET LOCAL idle_in_transaction_session_timeout = '3s'; SET LOCAL lock_timeout = '2s'",
    );
    const result = await work(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
export async function seed(id = "demo") {
  await db.query(
    "insert into matches(id,state) values ($1,$2) on conflict do nothing",
    [id, start()],
  );
  for (const [team, names] of players.entries())
    for (const [i, name] of names.entries())
      await db.query(
        "insert into players values ($1,$2,$3) on conflict do nothing",
        [teams[team], i, name],
      );
}
const event =
  "event || jsonb_strip_nulls(jsonb_build_object('line',line,'source',source))";
export async function snapshot(id = "demo"): Promise<Snapshot> {
  const {
    rows: [m],
  } = await db.query(
    `select seq,state,(select jsonb_agg(${event} order by seq) from balls where match=m.id and innings between ((state->>'fixture')::int*2-1) and (state->>'innings')::int and seq<=m.seq) as balls from matches m where id=$1`,
    [id],
  );
  const balls: Ball[] = m.balls ?? [];
  return {
    id,
    teams,
    score: m.state,
    lastSeq: m.seq,
    open: open(m.state),
    balls,
    updated: balls.at(-1)?.time ?? 0,
  };
}
export async function history(
  after: number,
  high = 2147483647,
): Promise<Ball[]> {
  return (
    await db.query(
      `select ${event} as ball from balls where match='demo' and seq>$1 and seq<=$2 order by seq limit 256`,
      [after, high],
    )
  ).rows.map((r) => r.ball);
}
export async function head(): Promise<number> {
  return (await db.query("select seq from matches where id='demo'")).rows[0]
    .seq;
}
export async function board() {
  return (
    await db.query(
      "select fan,name,sum(points)::int points from picks join users on users.id=fan where match='demo' and points is not null group by fan,name order by points desc,fan limit 100",
    )
  ).rows;
}
export async function advance(
  force = false,
  outcome?: Parameters<typeof bowl>[2],
) {
  return transaction(async (c) => {
    const {
      rows: [m],
    } = await c.query(
      "select *,due<=clock_timestamp() as ready from matches where id='demo' for update",
    );
    if (!force && !m.ready) return;
    const b = bowl(m.state, m.seq + 1, outcome ?? sampleOutcome(), Date.now()),
      s = b.score;
    await c.query(
      "insert into fixtures values ('demo',$1,null) on conflict do nothing",
      [s.fixture],
    );
    await c.query(
      "insert into innings(match,fixture,innings,score) values ('demo',$1,$2,$3) on conflict(match,innings) do update set score=excluded.score",
      [s.fixture, s.innings, s],
    );
    await c.query(
      "insert into balls(match,seq,innings,event) values ('demo',$1,$2,$3)",
      [b.seq, s.innings, b],
    );
    await c.query(
      "update matches set state=$1,seq=$2,due=clock_timestamp()+interval '2450 milliseconds' where id='demo'",
      [s, b.seq],
    );
    if (b.complete || s.ended) {
      for (const bucket of ["0-5", "6-10", "11+"])
        await c.query(
          "update picks set points=$1,total=$2 where match='demo' and fixture=$3 and innings=$4 and over_no=$5 and bucket=$6 and points is null and not void",
          [
            award(s.overRuns, bucket),
            s.overRuns,
            s.fixture,
            s.innings,
            b.over,
            bucket,
          ],
        );
      if (s.ended) {
        await c.query(
          "update picks set void=true where match='demo' and fixture=$1 and innings=$2 and over_no>$3",
          [s.fixture, s.innings, b.over],
        );
        if (s.team)
          await c.query(
            "update fixtures set result=$1 where match='demo' and fixture=$2",
            [s.result, s.fixture],
          );
      }
    }
    return b;
  });
}
