import { db, transaction } from "./db.ts";

export type Task = "ask" | "moderate" | "line" | "summary";
type Budget = { GEMINI_MODEL: string; AI_RPM: number; AI_RPD: number };
// Gemini's daily window follows Pacific midnight, including DST transitions.
const today =
  "(date_trunc('day',now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles')";

export async function reserve(task: Task, config: Budget) {
  return transaction(async (c) => {
    // Reserve before leaving the DB. Never hold this lock during inference.
    await c.query("select pg_advisory_xact_lock(7183)");
    const {
      rows: [usage],
    } = await c.query(
      `select count(*) filter(where started>=${today})::int as daily,
        count(*) filter(where started>now()-interval '1 minute')::int as rpm,
        count(*) filter(where started>=${today} and task=$2)::int as task_count,
        bool_or(retry_after>now()) as cooling
       from ai_calls where model=$1 and started>=least(${today},now()-interval '1 hour')`,
      [config.GEMINI_MODEL, task],
    );
    const background = task === "summary" || task === "line";
    const minute = background
      ? Math.max(1, Math.floor(config.AI_RPM / 2))
      : config.AI_RPM;
    // Each background task can use at most 1/8 of the daily budget.
    if (
      usage.cooling ||
      usage.rpm >= minute ||
      usage.daily >= config.AI_RPD ||
      (background && usage.task_count >= Math.floor(config.AI_RPD / 8))
    )
      throw Error("AI budget paused");
    return (
      await c.query(
        "insert into ai_calls(model,task) values($1,$2) returning id",
        [config.GEMINI_MODEL, task],
      )
    ).rows[0].id;
  });
}

export async function finish(id: string, result: string, elapsed: number) {
  await db.query(
    `update ai_calls set result=$2,elapsed_ms=$3,
        retry_after=case
          when $2='daily-quota' then ((now() at time zone 'America/Los_Angeles')::date+1)::timestamp at time zone 'America/Los_Angeles'
          when $2='http-429' then now()+interval '1 minute'
          when $2 in ('http-400','http-401','http-403','http-404') then now()+interval '15 minutes'
        end where id=$1`,
    [id, result, elapsed],
  );
}

export async function usageReport(config: Budget) {
  const { rows } = await db.query(
    `select task,result,count(*)::int as calls,max(started) as last,
       max(retry_after) filter(where retry_after>now()) as paused_until
     from ai_calls where model=$1 and started>=${today}
     group by task,result order by last desc`,
    [config.GEMINI_MODEL],
  );
  return { model: config.GEMINI_MODEL, dailyLimit: config.AI_RPD, today: rows };
}

// A single expiring timestamp, not an identifier or per-viewer tracking.
export async function noteAudience() {
  await db.query(`insert into ai_audience(match) values ('demo')
    on conflict(match) do update set seen=now() where ai_audience.seen < now()-interval '20 seconds'`);
}
export async function hasAudience() {
  return (
    (
      await db.query(
        "select 1 from ai_audience where match='demo' and seen>now()-interval '70 seconds'",
      )
    ).rowCount === 1
  );
}
