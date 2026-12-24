// Read stored events once, not synthetic keep-alive traffic. No app scorer imports.
import assert from "node:assert/strict";
const base = process.argv[2] ?? "http://127.0.0.1:3000";
const size = Number(process.argv[3] ?? 500);
assert(Number.isInteger(size) && size >= 2 && size <= 50000);
async function read(path) {
  const r = await fetch(new URL("/api/matches" + path, base), {
    signal: AbortSignal.timeout(120000),
  });
  assert.equal(r.status, 200);
  return r.json();
}
const [match] = await read("");
assert.equal(match.id, "demo");
const since = Math.max(0, match.lastSeq - size);
const { balls } = await read("/demo/balls?since=" + since);
assert(
  balls.length >= Math.max(2, match.lastSeq - since),
  "Insufficient history",
);
let worstGapMs = 0,
  checkedScores = 0;
const delays = [];
for (const [i, ball] of balls.entries()) {
  assert.equal(ball.type, "ball");
  assert.equal(ball.seq, since + i + 1);
  const prev = balls[i - 1];
  if (prev) {
    const gap = ball.time - prev.time;
    assert(gap > 0, "Non-increasing time at " + ball.seq);
    worstGapMs = Math.max(worstGapMs, gap);
    if (gap > 3000) delays.push({ seq: ball.seq, gap });
  } else if (since) continue; // The first row can be mid-innings.

  const prior = prev?.score;
  const reset = !prior || prior.ended;
  const before = reset ? null : prior;
  const legal = !["Wd", "Nb"].includes(ball.outcome);
  const bat = typeof ball.outcome === "number" ? ball.outcome : 0;
  const runs = (before?.runs ?? 0) + bat + Number(!legal);
  const n = (before?.legalBalls ?? 0) + Number(legal);
  const score = ball.score;
  assert.deepEqual(
    [
      ball.innings,
      score.innings,
      score.runs,
      score.wickets,
      score.extras,
      score.legalBalls,
      score.overs,
      score.rate,
      ball.legal,
      ball.batRuns,
      ball.extraRuns,
    ],
    [
      (prior?.innings ?? 0) + Number(reset),
      ball.innings,
      runs,
      (before?.wickets ?? 0) + Number(ball.outcome === "W"),
      (before?.extras ?? 0) + Number(!legal),
      n,
      Math.floor(n / 6) + "." + (n % 6),
      (n ? (6 * runs) / n : 0).toFixed(2),
      legal,
      bat,
      Number(!legal),
    ],
    "Score mismatch at " + ball.seq,
  );
  checkedScores++;
}
console.log({
  first: balls[0].seq,
  last: balls.at(-1).seq,
  count: balls.length,
  checkedScores,
  worstGapMs,
  overThreeSeconds: delays.length,
  examples: delays.slice(0, 5),
});
assert.equal(delays.length, 0, "Historical cadence exceeded 3 seconds");
