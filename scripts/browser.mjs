import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { local } from "./local.mjs";
const { start, stop, store, base } = await local("capture", 3222);
const browser = await chromium.launch();
try {
  // Give every viewport enough real feed rows to scroll past the scoreboard.
  for (let i = 0; i < 12; i++) await store.advance(true, 1);
  const oldSnapshot = await store.snapshot();
  await start();
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  const p = await context.newPage();
  const button = (name) => p.getByRole("button", { name, exact: true }).first();
  p.setDefaultTimeout(10000);
  await p.goto(base);
  await p.locator(".on").waitFor();
  for (const [width, height] of [
    [1517, 687],
    [1365, 618],
    [1440, 900],
    [768, 1024],
    [390, 844],
    [360, 800],
  ]) {
    await p.setViewportSize({ width, height });
    const layout = await p.locator(".hero").evaluate((hero) => {
      window.scrollTo(0, 0);
      const original = hero.getBoundingClientRect().top;
      window.scrollBy(0, 560);
      const rect = hero.getBoundingClientRect();
      return {
        moved: Math.abs(rect.top + window.scrollY - original),
        bottom: rect.bottom,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    assert.ok(layout.moved < 1, `Scoreboard followed the scroll at ${width}px`);
    assert.ok(layout.bottom < 0, `Scoreboard covered the feed at ${width}px`);
    assert.equal(layout.overflow, false);
  }
  await p.evaluate(() => window.scrollTo(0, 0));
  console.log("Scoreboard scroll passed at six viewport sizes");
  await button("Chat").click();
  const input = p.getByLabel("Message", { exact: true });
  await input.fill("Kochi!");
  await button("Send message").click();
  await p.getByLabel("Email").fill("demo@example.invalid");
  await p.getByLabel("Password").fill(randomUUID());
  await button("Continue").click();
  await p.getByRole("alert").waitFor();
  await button("Create a fan account").click();
  await p.getByLabel("Name", { exact: true }).fill("Sam");
  await button("Join now").click();
  await p.locator("dialog").waitFor({ state: "hidden" });
  assert.equal(await input.inputValue(), "Kochi!");
  await input.fill("idiot");
  await button("Send message").click();
  await p.getByText(/Keep chat respectful/).waitFor();
  for (let i = 0; i < 4; i++) {
    await input.fill("Go " + i);
    await button("Send message").click();
    await p
      .locator(".log")
      .getByText("Go " + i, { exact: false })
      .waitFor();
  }
  await input.fill("Too quick");
  await button("Send message").click();
  await p.getByText(/Slow down/).click();
  await button("Ask").click();
  await p.evaluate(() => {
    window.SpeechRecognition = class {
      start() {
        this.onresult({ results: [[{ transcript: "Current score" }]] });
      }
    };
  });
  await button("Voice input").click();
  const question = p.getByLabel("Question", { exact: true });
  assert.equal(await question.inputValue(), "Current score");
  await question.fill("Current score?");
  await button("Ask question").click();
  await p.locator(".answer").waitFor();
  await question.fill("Who has the most runs?");
  assert.equal(
    await p.locator(".answer").count(),
    0,
    "Answer from previous question is still visible",
  );
  const pending = Promise.withResolvers();
  await p.route(
    "**/demo/ask",
    async (route) => {
      await pending.promise;
      await route.continue();
    },
    { times: 1 },
  );
  const sent = p.waitForRequest("**/demo/ask");
  await button("Ask question").click();
  await sent;
  await question.fill("How many wickets?");
  pending.resolve();
  await p.waitForFunction(
    () => !document.querySelector('[aria-label="Ask question"]').disabled,
  );
  assert.equal(
    await p.locator(".answer").count(),
    0,
    "Delayed response belongs to another question",
  );
  await button("Ask question").click();
  await p
    .locator(".answer")
    .filter({ hasText: /wicket/ })
    .waitFor();
  console.log("Editing during and after Ask never shows a stale answer");
  await p.evaluate(() => {
    window.SpeechRecognition = class {
      start() {
        this.onerror();
      }
    };
  });
  await button("Voice input").click();
  await p.getByText(/Microphone unavailable/).waitFor();
  console.log(
    "invalid login, context, moderation, cooldown and simulated speech success/refusal passed",
  );
  // Freeze the first socket after ready, including its close handshake.
  // A replacement must recover from the saved cursor without waiting for close.
  const stalled = await browser.newPage();
  await stalled.addInitScript(() => {
    const Native = WebSocket;
    window.attempts = [];
    window.WebSocket = class extends Native {
      constructor(url) {
        super(url);
        window.attempts.push(Number(new URL(url).searchParams.get("since")));
        if (window.attempts.length !== 1) return;
        let frozen = false;
        this.addEventListener("message", (event) => {
          if (frozen) event.stopImmediatePropagation();
          else if (JSON.parse(event.data).type === "ready") {
            frozen = true;
            window.frozenAt = JSON.parse(event.data).seq;
          }
        });
        this.close = () => {};
      }
    };
  });
  await stalled.goto(base);
  await stalled.locator(".on").waitFor();
  await stalled.waitForFunction(
    () =>
      window.attempts.length > 1 &&
      JSON.parse(localStorage.getItem("krik.public.v1")).lastSeq >
        window.frozenAt &&
      document.querySelector(".badge.on"),
    null,
    { timeout: 12000 },
  );
  const { attempts, frozenAt } = await stalled.evaluate(() => ({
    attempts: window.attempts,
    frozenAt: window.frozenAt,
  }));
  assert.deepEqual(attempts.slice(1), [frozenAt]);
  console.log(
    "Stalled socket recovered without a close event at cursor",
    frozenAt,
  );
  await context.close();
  await stalled.close();
  await stop();
  for (let i = 0; i < 520; i++) await store.advance(true, 1);
  const target = await store.snapshot();
  await start();
  const returning = await browser.newPage();
  await returning.addInitScript((old) => {
    const key = "krik.public.v1";
    localStorage.setItem(key, JSON.stringify(old));
    window.writes = [];
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, value) {
      if (k === key) window.writes.push(JSON.parse(value).lastSeq);
      write.call(this, k, value);
    };
    // Drop one frame halfway through replay, without closing the socket.
    const Native = WebSocket;
    window.cursors = [];
    window.received = [];
    window.WebSocket = class extends Native {
      constructor(url) {
        super(url);
        window.cursors.push(Number(new URL(url).searchParams.get("since")));
        const first = window.cursors.length === 1;
        this.addEventListener("message", (event) => {
          const msg = JSON.parse(event.data);
          if (msg.type !== "ball") return;
          if (first && msg.seq === old.lastSeq + 257) {
            event.stopImmediatePropagation();
          } else if (!first || msg.seq < old.lastSeq + 257) {
            window.received.push(msg.seq);
          }
        });
      }
    };
  }, oldSnapshot);
  await returning.goto(base);
  await returning.locator(".on").waitFor({ timeout: 15000 });
  const replay = await returning.evaluate(() => ({
    cursors: window.cursors,
    writes: window.writes,
    received: window.received,
    saved: JSON.parse(localStorage.getItem("krik.public.v1")),
  }));
  assert.deepEqual(replay.cursors, [
    oldSnapshot.lastSeq,
    oldSnapshot.lastSeq + 256,
  ]);
  assert.deepEqual(
    replay.received,
    Array.from(
      { length: replay.saved.lastSeq - oldSnapshot.lastSeq },
      (_, i) => oldSnapshot.lastSeq + 1 + i,
    ),
  );
  assert(replay.saved.lastSeq >= target.lastSeq);
  assert.deepEqual(replay.saved.score, replay.saved.balls.at(-1).score);
  assert.equal(replay.saved.lastSeq, replay.saved.balls.at(-1).seq);
  assert(
    replay.writes.length < 12,
    "Excessive replay saves: " + replay.writes.length,
  );
  console.log(
    "Interrupted browser replay",
    replay.cursors,
    "recovered",
    replay.saved.lastSeq,
    "with",
    replay.writes.length,
    "saves",
  );
  await returning.close();
  await stop();
  // Finish the current fixture and prepare one known chase. No browser test
  // controls are exposed by the application or used against hosted data.
  let score = (await store.snapshot()).score;
  while (!(score.team === 1 && score.ended))
    score = (await store.advance(true, 6)).score;
  for (let i = 0; i < 30; i++) await store.advance(true, 1);
  await store.advance(true, 4);
  await store.db.query("update matches set due=now()+interval '1 hour'");
  await start();
  const phone = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  const card = await phone.newPage();
  mkdirSync("artifacts/screenshots", { recursive: true });
  card.setDefaultTimeout(10000);
  await card.goto(base);
  await card.locator(".on").waitFor();
  await card.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  async function bothInnings(label) {
    await card.getByRole("button", { name: "Scorecard", exact: true }).click();
    await card.getByRole("table", { name: "Jaipur Blaze batting" }).waitFor();
    await card.getByRole("button", { name: /Kochi Tides.*30\/0/ }).click();
    await card.getByRole("table", { name: "Kochi Tides batting" }).waitFor();
    await card.screenshot({
      path: "artifacts/screenshots/scorecard-" + label + ".png",
      fullPage: true,
    });
    assert.equal(await card.getByText(/Over \d+ ·/).count(), 5);
    assert.match(
      await card.locator(".hero .active").innerText(),
      /Jaipur Blaze/,
    );
    assert(
      await card.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await card.getByRole("button", { name: /Jaipur Blaze.*4\/0/ }).click();
    assert.equal(await card.getByText(/Over \d+ ·/).count(), 1);
  }
  await bothInnings("chase");
  await phone.setOffline(true);
  await card.reload({ waitUntil: "domcontentloaded" });
  await card.locator(".badge").filter({ hasText: "Offline" }).waitFor();
  await bothInnings("offline");
  console.log(
    "Both innings available live and after offline reload; header still shows the chase",
  );
} finally {
  await browser.close();
  await stop();
  await store.db.end();
}
