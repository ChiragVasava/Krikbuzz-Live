import { test, expect } from "vitest";
import { start, bowl, award, buckets, open, next } from "./cricket.ts";
test("a replay has no random, clock or mutation dependency", () => {
  const original = Object.freeze(start());
  const ball = bowl(original, 1, 4, 123);
  expect(ball.time).toBe(123);
  expect(bowl(original, 1, 4, 123)).toEqual(ball);
  expect(original).toEqual(start());
});
test("eight event reference and strike", () => {
  let s = start();
  const a = ([1, "Wd", 4, "Nb", 0, 2, "W", 1] as const).map((x, i) => {
    const b = bowl(s, i + 1, x);
    s = b.score;
    return b;
  });
  expect(s).toMatchObject({
    overs: "1.0",
    runs: 10,
    extras: 2,
    wickets: 1,
    rate: "10.00",
    striker: 2,
  });
  expect(a[1].striker).toBe(a[0].nonStriker);
  expect(a[1].legal).toBe(false);
  expect(a[7].seq).toBe(8);
});
test("first wide locks, over boundary rotates, all out, chase and tie loop", () => {
  for (const x of ["Wd", "Nb"] as const)
    expect(open(bowl(start(), 1, x).score)?.over).toBe(2);
  let s = start();
  for (let n = 1; n <= 10; n++) {
    s = bowl(s, n, "W").score;
    if (n === 6) expect(s.striker).toBe(1);
  }
  expect(next(s).target).toBe(1);
  const win = bowl(s, 11, "Wd").score;
  expect(win.result).toMatch(/Jaipur/);
  expect(next(win).fixture).toBe(2);
  s = start(2, 1);
  for (let n = 1; n <= 30; n++) s = bowl(s, n, 0).score;
  expect(s.result).toBe("Match tied");
  expect(bowl(s, 31, 4)).toMatchObject({
    seq: 31,
    innings: 3,
    fixture: 2,
    score: { runs: 4 },
  });
});
test("all buckets on both edges", () => {
  for (const [i, total] of [0, 5, 6, 10, 11, 36].entries())
    expect(buckets.map((p) => award(total, p))).toEqual(
      [
        [10, 3, 0],
        [3, 10, 3],
        [0, 3, 10],
      ][Math.floor(i / 2)],
    );
});
