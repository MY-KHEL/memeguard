import { eq } from "drizzle-orm";
import webpush from "web-push";
import { schema, type Database } from "@meme-guard/db";
import { pushMessage, pushStatusExpired, vapidConfig } from "@meme-guard/shared-types";
import { getWebEnv } from "@/lib/env";
import { logger } from "@/lib/logger";

/** Sends only when VAPID keys exist and the user turned web push on. Never throws. */
export async function deliverWebPush(db: Database, userId: string, payload: Record<string, unknown>): Promise<void> {
  const env = getWebEnv();
  const vapid = vapidConfig(env);
  if (!vapid) return;
  try {
    const [user] = await db.select({ settings: schema.users.settings }).from(schema.users).where(eq(schema.users.id, userId)).limit(1);
    const raw = user?.settings;
    const alerts = raw && typeof raw === "object" && "alerts" in raw ? (raw as { alerts?: { webPush?: boolean } }).alerts : undefined;
    if (!alerts?.webPush) return;
    const subs = await db.select().from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.userId, userId));
    if (subs.length === 0) return;
    webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
    const body = pushMessage(payload);
    for (const sub of subs) {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, body);
      } catch (error) {
        const status = error && typeof error === "object" && "statusCode" in error ? Number((error as { statusCode: unknown }).statusCode) : 0;
        if (pushStatusExpired(status)) {
          await db.delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.id, sub.id));
        }
        logger.warn({ err: error instanceof Error ? error.message : String(error), status }, "web push failed");
      }
    }
  } catch (error) {
    logger.warn({ err: error instanceof Error ? error.message : String(error) }, "web push failed");
  }
}
