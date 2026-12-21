import { chromium } from "playwright";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { local } from "./local.mjs";
const { start, stop, store, base } = await local("capture", 3222);
const browser = await chromium.launch();
try {
  await start();
  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  const p = await context.newPage();
  const button = (name) => p.getByRole("button", { name, exact: true }).first();
  p.setDefaultTimeout(10000);
  await p.goto(base);
  await p.locator(".on").waitFor();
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
} finally {
  await browser.close();
  await stop();
  await store.db.end();
}
