import { test, expect, vi, afterEach } from "vitest";
import { bowl, start, teams, open } from "./cricket.ts";
vi.mock("./db.ts", () => ({ db: {} }));
vi.mock("./limits.ts", () => ({
  limit: async () => {},
  fail: (status: number) => {
    throw Object.assign(Error(), { status });
  },
}));
vi.stubEnv("AI_MODE", "live");
vi.stubEnv("GEMINI_KEY", "dummy");
vi.stubEnv("AI_TIMEOUT", "80");
const { moderate, annotate, ask, refusal, modelAccess } =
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
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite",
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
    "Dev Nair, Arun Roy — 1 runs",
  );
  fake({ kind: "player", name: "Dev Nair" });
  expect(await ask("How many for Joe?", m)).toBe(refusal);
  fake({ kind: "player", name: "Dev" });
  expect(await ask("How many for Dev?", m)).toMatch(/full player name/);
  fake({ kind: "sql", query: "made up" });
  expect(await ask("Score?", m)).toBe(refusal);
});
