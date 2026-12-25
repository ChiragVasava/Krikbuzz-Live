import { test, expect, vi, afterEach } from "vitest";
import { bowl, start, teams, open } from "./cricket.ts";
vi.mock("./db.ts", () => ({
  db: { query: vi.fn(async () => ({ rows: [] })) },
}));
vi.mock("./budget.ts", () => ({
  reserve: async () => 1,
  finish: async () => {},
  hasAudience: async () => true,
}));
vi.mock("./limits.ts", () => ({
  limit: async () => {},
  fail: (status: number) => {
    throw Object.assign(Error(), { status });
  },
}));
vi.stubEnv("AI_MODE", "live");
vi.stubEnv("GEMINI_KEY", "dummy");
vi.stubEnv("AI_TIMEOUT", "80");
const { moderate, annotate, ask, refusal, modelAccess, safePhrase } =
  await import("./ai.ts");
afterEach(() => vi.unstubAllGlobals());
test("deployment preflight only reads metadata and redacts errors", async () => {
  const read = vi.fn(async () =>
    Response.json({
      supportedGenerationMethods: ["generateContent"],
    }),
  );
  vi.stubGlobal("fetch", read);
  expect(await modelAccess()).toBe("metadata OK");
  expect(read).toHaveBeenCalledWith(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite",
    expect.objectContaining({ headers: { "x-goog-api-key": "dummy" } }),
  );
  vi.stubGlobal(
    "fetch",
    async () => new Response("sensitive", { status: 403 }),
  );
  expect(await modelAccess()).toBe("HTTP 403");
  vi.stubGlobal("fetch", async () => {
    throw Error("sensitive");
  });
  expect(await modelAccess()).toBe("metadata unavailable");
});
function fake(payload: unknown) {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
  );
}
test("malformed, outage and timeout withhold chat", async () => {
  fake({ allow: "yes" });
  await expect(moderate("Nice")).rejects.toMatchObject({ status: 503 });
  vi.stubGlobal("fetch", async () => new Response(null, { status: 503 }));
  await expect(moderate("Nice")).rejects.toMatchObject({ status: 503 });
  vi.stubGlobal(
    "fetch",
    (_: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(Error())),
      ),
  );
  await expect(moderate("Nice")).rejects.toMatchObject({ status: 503 });
});
test("only validated slot phrases are reusable, with distinct provenance", async () => {
  const { db } = await import("./db.ts");
  const phrase = "{bowler} bowls to {striker}: {detail}";
  expect(safePhrase(phrase)).toBe(true);
  expect(safePhrase("{striker} bowls to {bowler}: {detail}")).toBe(false);
  expect(safePhrase("{bowler} to {striker} facing {detail}")).toBe(false);
  expect(safePhrase("{detail} — {striker} faces {bowler}")).toBe(true);
  for (const suffix of [
    " 99",
    " Jack",
    " {detail}",
    " cover drive",
    " WICKET",
    " <script>",
  ])
    expect(safePhrase(phrase + suffix)).toBe(false);
  fake({ lines: [phrase, phrase + " SIX"] });
  const ball = bowl(start(), 1, 4);
  expect(await annotate(ball)).toEqual({
    source: "live",
    line: ball.bowler + " bowls to " + ball.striker + ": FOUR",
  });
  vi.mocked(db.query).mockResolvedValueOnce({
    rows: [{ phrases: [phrase], fresh: true }],
  } as never);
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const next = bowl(ball.score, 2, 4);
  expect((await annotate(next)).source).toBe("cached");
  expect(fetcher).not.toHaveBeenCalled();
});
test("transient overload retries once; quota and invalid verdicts never retry", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(
      Response.json({
        candidates: [{ content: { parts: [{ text: '{"allow":true}' }] } }],
      }),
    )
    .mockResolvedValueOnce(new Response("PerDay", { status: 429 }));
  vi.stubGlobal("fetch", fetcher);
  await moderate("Lovely bowling!");
  expect(fetcher).toHaveBeenCalledTimes(2);
  await expect(moderate("Lovely bowling!")).rejects.toMatchObject({
    status: 503,
  });
  expect(fetcher).toHaveBeenCalledTimes(3);
});
test("context decision and invented commentary are not trusted as facts", async () => {
  fake({ allow: false });
  await expect(moderate("Your family regrets you")).rejects.toMatchObject({
    status: 422,
  });
  fake({ allow: true });
  await moderate("Superb over");
  fake({ template: "Century! 100 for Joe" });
  const b = bowl(start(), 1, 0);
  expect(await annotate(b)).toEqual({ source: "fallback", line: b.line });
});
test("model cannot award fictitious runs, invent a player or break a tie", async () => {
  const first = bowl(start(), 1, 1);
  const second = bowl(first.score, 2, 1);
  const m = {
    id: "demo",
    teams,
    balls: [first, second],
    score: second.score,
    lastSeq: 2,
    open: open(second.score),
    updated: 0,
  };
  fake({ kind: "top", answer: "Joe 999" });
  expect(await ask("Who is leading?", m)).toContain(
    "Dev Nair, Arun Roy — 1 run.",
  );
  fake({ kind: "player", name: "Dev Nair" });
  expect(await ask("How many for Joe?", m)).toBe(refusal);
  fake({ kind: "player", name: "Dev" });
  expect(await ask("How many for Dev?", m)).toMatch(/full player name/);
  fake({ kind: "sql", query: "made up" });
  expect(await ask("Score?", m)).toBe(refusal);
});
test("Ask checks the requested over and the active innings against the question", async () => {
  let score = start();
  const balls = Array.from({ length: 7 }, (_, i) => {
    const b = bowl(score, i + 1, i === 6 ? 4 : 0);
    score = b.score;
    return b;
  });
  const m = {
    id: "demo",
    teams,
    score,
    balls,
    lastSeq: 7,
    open: open(score),
    updated: 0,
  };
  fake({ kind: "over", over: 2 });
  expect(await ask("How many did they score?", m)).toBe(refusal);
  expect(await ask("How many runs in over 1?", m)).toBe(refusal);
  expect(await ask("How many runs in the second over?", m)).toContain(
    "Over 2: 4 runs.",
  );
  expect(await ask("What about over 2 of the second innings?", m)).toBe(
    refusal,
  );
  fake({ kind: "player", name: "Roy" });
  expect(await ask("How many for Leroy?", m)).toBe(refusal);
  expect(await ask("How many for Arun Roy?", m)).toContain("Arun Roy: 4 runs.");
  fake({ kind: "player", name: "Arun Roy" });
  const first = balls[0];
  expect(
    await ask("How many for Arun Roy?", {
      ...m,
      score: first.score,
      balls: [first],
      lastSeq: 1,
    }),
  ).toContain("Arun Roy: 0 runs.");
});
