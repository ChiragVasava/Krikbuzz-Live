import * as webpush from "web-push";
import { z } from "zod";
import { db } from "./db.ts";
import type { Ball } from "./cricket.ts";
import { fail } from "./limits.ts";
const { VAPID_PUBLIC, VAPID_PRIVATE, VAPID_CONTACT } = process.env;
if (VAPID_PUBLIC)
  webpush.setVapidDetails(
    z.string().url().parse(VAPID_CONTACT),
    VAPID_PUBLIC,
    z.string().parse(VAPID_PRIVATE),
  );
export async function subscribe(body: unknown) {
  if (!VAPID_PUBLIC) fail(503, "Push not configured");
  const { endpoint, keys } = z
    .object({
      endpoint: z.string().url().max(1600),
      keys: z
        .object({ p256dh: z.string().max(160), auth: z.string().max(80) })
        .optional(),
    })
    .parse(body);
  const url = new URL(endpoint);
  if (
    url.protocol !== "https:" ||
    url.port ||
    ![
      "fcm.googleapis.com",
      "updates.push.services.mozilla.com",
      "web.push.apple.com",
    ].includes(url.hostname)
  )
    fail(400, "Unsupported push host");
  if (keys)
    await db.query(
      "insert into subscriptions values($1,$2) on conflict(endpoint) do update set data=excluded.data",
      [endpoint, { endpoint, keys }],
    );
  else
    await db.query("delete from subscriptions where endpoint=$1", [endpoint]);
}
export async function notify(b: Ball) {
  if (!VAPID_PUBLIC || !b.wicket) return;
  const { rows } = await db.query("select * from subscriptions");
  for (const row of rows)
    try {
      await webpush.sendNotification(
        row.data,
        JSON.stringify({ seq: b.seq, line: b.line }),
        { TTL: 60, topic: "wicket" + b.seq },
      );
    } catch (e) {
      if ([404, 410].includes((e as { statusCode: number }).statusCode))
        await db.query("delete from subscriptions where endpoint=$1", [
          row.endpoint,
        ]);
    }
}
