import { transaction } from "./db.ts";
export function fail(status: number, message: string): never {
  throw Object.assign(Error(message), { status });
}
export async function limit(
  key: string,
  max = 5,
  window = 10000,
  clock?: number,
) {
  await transaction(async (c) => {
    await c.query(
      "insert into limits values ($1,ARRAY[]::bigint[]) on conflict do nothing",
      [key],
    );
    const {
      rows: [r],
    } = await c.query("select times from limits where key=$1 for update", [
      key,
    ]);
    const now =
      clock ??
      Number(
        (
          await c.query(
            "select extract(epoch from clock_timestamp())*1000 as ms",
          )
        ).rows[0].ms,
      );
    const times: number[] = r.times
      .map(Number)
      .filter((t: number) => t > now - window);
    if (times.length >= max)
      throw Object.assign(Error("Slow down. Please try again shortly."), {
        status: 429,
        retry: Math.ceil((times[0] + window - now) / 1000),
      });
    await c.query("update limits set times=$2 where key=$1", [
      key,
      [...times, Math.floor(now)],
    ]);
  });
}
