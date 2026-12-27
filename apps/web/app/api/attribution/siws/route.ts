import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { schema } from "@meme-guard/db";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { requireUser } from "@/lib/auth/user";
import { getDb } from "@/lib/db";
import { getRedis } from "@/lib/providers";

export const dynamic = "force-dynamic";

const SIWS_PREFIX = "mg:siws:";

/**
 * Opt-in wallet↔X attribution (SIWS-style).
 * 1) GET → challenge message for the signed-in wallet.
 * 2) POST → verify Ed25519 signature over the challenge + optional X handle claim.
 * Verification of the X account ownership is a follow-up OAuth step; this stores
 * OPT_IN_VERIFIED only when the wallet signature matches the session wallet.
 */

export const GET = withErrorBoundary("GET /api/attribution/siws", async () => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);
  const nonce = crypto.randomUUID().replace(/-/g, "");
  const issuedAt = new Date().toISOString();
  const message = [
    "Meme Guard opt-in X attribution",
    `Wallet: ${auth.user.walletAddress}`,
    `Nonce: ${nonce}`,
    `Issued At: ${issuedAt}`,
    "This proves wallet control. It does not move funds or share a seed phrase.",
  ].join("\n");
  await getRedis().set(`${SIWS_PREFIX}${auth.user.walletAddress}`, JSON.stringify({ nonce, issuedAt, message }), "EX", 600);
  return jsonOk({ wallet: auth.user.walletAddress, nonce, issuedAt, message });
});

const postSchema = z.object({
  signature: z.string().min(64),
  handle: z
    .string()
    .trim()
    .min(1)
    .max(32)
    .regex(/^[A-Za-z0-9_]{1,32}$/),
  message: z.string().min(1),
});

export const POST = withErrorBoundary("POST /api/attribution/siws", async (request: Request) => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);

  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid body");

  const raw = await getRedis().get(`${SIWS_PREFIX}${auth.user.walletAddress}`);
  if (!raw) return jsonError(400, "challenge expired");
  let challenge: { nonce: string; issuedAt: string; message: string };
  try {
    challenge = JSON.parse(raw) as { nonce: string; issuedAt: string; message: string };
  } catch {
    return jsonError(400, "challenge invalid");
  }
  if (parsed.data.message !== challenge.message) return jsonError(400, "message mismatch");

  const { verifySiwsSignature } = await import("@/lib/attribution/siws");
  const ok = await verifySiwsSignature(auth.user.walletAddress, parsed.data.message, parsed.data.signature);
  if (!ok) return jsonError(401, "invalid signature");

  await getRedis().del(`${SIWS_PREFIX}${auth.user.walletAddress}`);

  const { db } = getDb();
  const handle = parsed.data.handle.replace(/^@/, "");
  let [account] = await db
    .select()
    .from(schema.socialAccounts)
    .where(and(eq(schema.socialAccounts.provider, "x"), eq(schema.socialAccounts.handle, handle)))
    .limit(1);
  if (!account) {
    [account] = await db
      .insert(schema.socialAccounts)
      .values({
        provider: "x",
        providerAccountId: `optin:${handle.toLowerCase()}`,
        handle,
        metrics: { optIn: true },
        observedAt: new Date(),
      })
      .returning();
  }

  const [row] = await db
    .insert(schema.walletAttributions)
    .values({
      wallet: auth.user.walletAddress,
      chain: "solana",
      accountId: account?.id ?? null,
      attributionClass: "OPT_IN_VERIFIED",
      confidence: 80,
      evidenceSource: "siws",
      evidenceRef: challenge.nonce,
      status: "active",
      observedAt: new Date(),
      expiresAt: new Date(Date.now() + 90 * 86_400_000),
    })
    .returning({ id: schema.walletAttributions.id });

  return jsonOk({ id: row?.id, wallet: auth.user.walletAddress, handle, class: "OPT_IN_VERIFIED" });
});
