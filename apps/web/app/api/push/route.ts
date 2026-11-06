import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { schema } from "@meme-guard/db";
import { vapidConfig } from "@meme-guard/shared-types";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { requireUser } from "@/lib/auth/user";
import { getDb } from "@/lib/db";
import { getWebEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

const subscriptionSchema = z.object({
  endpoint: z.string().url(),
  p256dh: z.string().min(1),
  auth: z.string().min(1),
});

export const GET = withErrorBoundary("GET /api/push", async () => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);
  const vapid = vapidConfig(getWebEnv());
  if (!vapid) return jsonError(404, "web push is not configured");
  return jsonOk(z.object({ publicKey: z.string() }).parse({ publicKey: vapid.publicKey }));
});

export const POST = withErrorBoundary("POST /api/push", async (request: Request) => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);
  if (!vapidConfig(getWebEnv())) return jsonError(404, "web push is not configured");
  const parsed = subscriptionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid subscription");
  const { db } = getDb();
  await db
    .insert(schema.pushSubscriptions)
    .values({
      userId: auth.user.id,
      endpoint: parsed.data.endpoint,
      p256dh: parsed.data.p256dh,
      auth: parsed.data.auth,
    })
    .onConflictDoUpdate({
      target: schema.pushSubscriptions.endpoint,
      set: { userId: auth.user.id, p256dh: parsed.data.p256dh, auth: parsed.data.auth },
    });
  return jsonOk(z.object({ ok: z.literal(true) }).parse({ ok: true }));
});

export const DELETE = withErrorBoundary("DELETE /api/push", async (request: Request) => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);
  const parsed = z.object({ endpoint: z.string().url() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid subscription");
  const { db } = getDb();
  await db
    .delete(schema.pushSubscriptions)
    .where(and(eq(schema.pushSubscriptions.endpoint, parsed.data.endpoint), eq(schema.pushSubscriptions.userId, auth.user.id)));
  return jsonOk(z.object({ ok: z.literal(true) }).parse({ ok: true }));
});
