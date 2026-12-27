import { liveSellSchema } from "@meme-guard/shared-types";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { requireUser } from "@/lib/auth/user";
import { assertLiveAccess } from "@/lib/trading/live-gates";
import { liveSell } from "@/lib/trading/live-sell";

export const dynamic = "force-dynamic";

export const POST = withErrorBoundary("POST /api/trade/live/sell/execute", async (request: Request) => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);

  const access = await assertLiveAccess({ wallet: auth.user.walletAddress, settings: auth.settings });
  if (!access.ok) return jsonError(access.status, access.error);

  const parsed = liveSellSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid body");

  const result = await liveSell(auth.user, auth.settings, parsed.data);
  if (!result.ok) return jsonError(result.status, result.error);
  return jsonOk({ positionId: result.positionId, signature: result.signature, closed: result.closed });
});
