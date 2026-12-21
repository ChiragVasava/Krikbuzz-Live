// Browser-only proof: inject via Chromium DevTools, never contact a push provider.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chromium" });
try {
  const origin = "http://127.0.0.1:3100";
  const ctx = await browser.newContext();
  await ctx.grantPermissions(["notifications"], { origin });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  let registrationId;
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    for (const r of registrations)
      if (r.scopeURL === origin + "/") registrationId = r.registrationId;
  });
  await cdp.send("ServiceWorker.enable");
  await page.goto(origin);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const worker = ctx.serviceWorkers()[0];
  assert.equal(await page.evaluate(() => Notification.permission), "granted");
  await page.goto("about:blank");
  assert.equal(
    await worker.evaluate(async () => (await self.clients.matchAll()).length),
    0,
  );
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin,
    registrationId,
    data: JSON.stringify({ seq: 999, line: "Local browser test" }),
  });
  const tags = await worker.evaluate(async () => {
    for (let n = 0; n < 30; n++) {
      const notes = await self.registration.getNotifications();
      if (notes.length) {
        const result = notes.map((n) => n.tag);
        for (const n of notes) n.close();
        return result;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return [];
  });
  assert.deepEqual(tags, ["ball-999"]);
  console.log(
    "Background notification registered (injected push, no VAPID transport)",
  );
} finally {
  await browser.close();
}
