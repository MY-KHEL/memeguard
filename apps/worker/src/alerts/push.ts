import { eq } from "drizzle-orm";
import webpush from "web-push";
import { schema, type Database } from "@meme-guard/db";
import { pushMessage, pushStatusExpired, vapidConfig } from "@meme-guard/shared-types";
import type { Logger } from "../logger";

export async function deliverWebPush(deps: {
  db: Database;
  log: Logger;
  env: { VAPID_PUBLIC_KEY?: string; VAPID_PRIVATE_KEY?: string; VAPID_SUBJECT?: string };
  userId: string;
  payload: Record<string, unknown>;
}): Promise<void> {
  const vapid = vapidConfig(deps.env);
  if (!vapid) return;
  try {
    const [user] = await deps.db
      .select({ settings: schema.users.settings })
      .from(schema.users)
      .where(eq(schema.users.id, deps.userId))
      .limit(1);
    const raw = user?.settings;
    const alerts =
      raw && typeof raw === "object" && "alerts" in raw ? (raw as { alerts?: { webPush?: boolean } }).alerts : undefined;
    if (!alerts?.webPush) return;

    const subs = await deps.db
      .select()
      .from(schema.pushSubscriptions)
      .where(eq(schema.pushSubscriptions.userId, deps.userId));
    if (subs.length === 0) return;

    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    const body = pushMessage(deps.payload);
    for (const sub of subs) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, body);
      } catch (error) {
        const status = error && typeof error === "object" && "statusCode" in error ? Number((error as { statusCode: unknown }).statusCode) : 0;
        if (pushStatusExpired(status)) {
          await deps.db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, sub.id));
        }
        deps.log.warn({ err: error instanceof Error ? error.message : String(error), status }, "web push failed");
      }
    }
  } catch (error) {
    deps.log.warn({ err: error instanceof Error ? error.message : String(error) }, "web push failed");
  }
}
