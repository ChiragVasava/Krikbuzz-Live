import { chromium } from "playwright";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as pause } from "node:timers/promises";
import { local } from "./local.mjs";
const { base, start, stop, store } = await local("capture", 3222);
const dir = "artifacts/screenshots/";
mkdirSync(dir, { recursive: true });
mkdirSync("artifacts/demo", { recursive: true });
const browser = await chromium.launch(),
  errors = [];
const pwd = randomBytes(16).toString("hex");
const accounts = ["Mira", "Arjun"].map((name) => ({
  name,
  email: name + "@example.invalid",
  password: pwd,
}));
const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();
async function open(context) {
  const p = await context.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => {
    if (m.type() === "error" && !/net::ERR_|status of 4/.test(m.text()))
      errors.push(m.text());
  });
  p.setDefaultTimeout(12000);
  await p.goto(base);
  await p.locator(".on").waitFor();
  return p;
}
async function auth(p, a, signup = true) {
  await button(p, "Sign in").click();
  if (signup) {
    await button(p, "Create a fan account").click();
    await p.getByLabel("Name", { exact: true }).fill(a.name);
  }
  await p.getByLabel("Email").fill(a.email);
  await p.getByLabel("Password").fill(pwd);
  await button(p, signup ? "Join now" : "Continue").click();
  await p.locator("dialog").waitFor({ state: "hidden" });
}
async function shot(p, name) {
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  await p.screenshot({ path: dir + name + ".png" });
  console.log(name);
}
async function send(p, text) {
  await p.getByLabel("Message", { exact: true }).fill(text);
  await button(p, "Send message").click();
  await p.getByText(text, { exact: false }).first().waitFor();
}
try {
  await start();
  const c = await browser.newContext({ viewport: { width: 390, height: 844 } }),
    d = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await open(c),
    q = await open(d);
  await Promise.all([auth(p, accounts[0]), auth(q, accounts[1])]);
  await button(q, "Chat").click();
  await send(q, "What a start for Kochi!");
  await button(p, "Chat").click();
  await p.getByText("What a start", { exact: false }).waitFor();
  await button(p, "Live").click();
  await pause(3500);
  await shot(p, "mobile");
  const issues = (await new AxeBuilder({ page: p }).analyze()).violations;
  console.log(
    "axe",
    issues.map((x) => [x.id, x.impact, x.nodes[0].target]),
  );
  await p.setViewportSize({ width: 360, height: 800 });
  await shot(p, "narrow");
  await p.setViewportSize({ width: 768, height: 1024 });
  await shot(p, "tablet");
  await button(q, "Predict").click();
  await shot(q, "desktop");
  await button(p, "Scorecard").click();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await c.setOffline(true);
  await p.reload();
  await button(p, "Scorecard").click();
  await pause(1500);
  await shot(p, "offline");
  await c.setOffline(false);
  await p.locator(".on").waitFor();
  await c.close();
  // Prepare an early over before recording. No test controls in the app.
  let m = await store.snapshot();
  while (m.score.team !== 0 || m.score.legalBalls > 2 || m.score.ended) {
    await store.advance(true);
    m = await store.snapshot();
  }
  const video = await browser.newContext({
    viewport: { width: 1280, height: 850 },
    recordVideo: {
      dir: "artifacts/demo/raw",
      size: { width: 1280, height: 850 },
    },
  });
  // Also exercise login outside the video. Trim the recorded context to the signed-in state below.
  const check = await browser.newContext(),
    loginPage = await open(check);
  await auth(loginPage, accounts[0], false);
  await check.close();
  const page = await open(video);
  await page.evaluate(() => {
    const label = document.createElement("div");
    label.textContent = "LOCAL DEMO   /   TEST MODEL";
    label.style.cssText =
      "position:fixed;top:24px;left:43%;z-index:10;color:white;font:bold 12px Arial;letter-spacing:1px";
    document.body.append(label);
  });
  await auth(page, accounts[0], false);
  const file = page.video();
  const begin = Date.now();
  await pause(3900);
  await page.locator(".choices button").nth(1).click();
  await page.getByText(/Pick locked/).waitFor();
  await pause(5000);
  await button(page, "Chat").click();
  await pause(2000);
  await send(page, "Can Jaipur hold them under 50?");
  await pause(2500);
  await button(q, "Chat").click();
  await send(q, "They need a wicket here.");
  await pause(3200);
  await shot(page, "chat");
  await button(page, "Ask").click();
  await button(page, "Who is the top scorer?").click();
  await pause(1800);
  await button(page, "Ask question").click();
  await page.locator(".answer").waitFor();
  await pause(4500);
  await shot(page, "answer");
  await page
    .getByLabel("Question", { exact: true })
    .fill("Who will win tomorrow?");
  await pause(1700);
  await button(page, "Ask question").click();
  await page.getByText(/I can only verify/).waitFor();
  await pause(4000);
  await shot(page, "refusal");
  await button(page, "Predict").click();
  await page
    .getByText(/runs · \+/)
    .first()
    .waitFor({ timeout: 30000 });
  await page
    .getByText(/Mira.*you/)
    .first()
    .evaluate((el) => el.scrollIntoView({ block: "center" }));
  await pause(3600);
  await shot(page, "leaderboard");
  await button(page, "Scorecard").click();
  await pause(4500);
  await video.setOffline(true);
  await pause(7200);
  await video.setOffline(false);
  await page.locator(".on").waitFor();
  await button(page, "Live").click();
  await pause(Math.max(5000, 69000 - (Date.now() - begin)));
  await video.close();
  const raw = await file.path();
  const duration = Number(
    execFileSync("ffprobe", [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "csv=p=0",
      raw,
    ]),
  );
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-y",
    "-ss",
    String(Math.max(0, duration - 68)),
    "-i",
    raw,
    "-c:v",
    "libvpx-vp9",
    "-threads",
    "4",
    "-speed",
    "5",
    "-crf",
    "26",
    "-b:v",
    "0",
    "artifacts/demo/krikbuzz-live.webm",
  ]);
  console.log("console errors", errors);
  assert.deepEqual(errors, []);
  assert.ok(!issues.some((x) => ["critical", "serious"].includes(x.impact)));
} finally {
  await browser.close();
  await stop();
  await store.db.end();
}
