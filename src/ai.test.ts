import { test, expect, vi, afterEach } from "vitest";
import { bowl, start } from "./cricket.ts";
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
const { moderate, annotate } = await import("./ai.ts");
afterEach(() => vi.unstubAllGlobals());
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
