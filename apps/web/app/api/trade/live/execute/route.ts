import { liveBuySchema } from "@meme-guard/shared-types";
import { tradingConfig } from "@meme-guard/trading";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { requireUser } from "@/lib/auth/user";
import { liveBuy } from "@/lib/trading/live-execute";
import { assertLiveAccess, liveMaxOrderSol } from "@/lib/trading/live-gates";

export const dynamic = "force-dynamic";

export const POST = withErrorBoundary("POST /api/trade/live/execute", async (request: Request) => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);

  const access = await assertLiveAccess({ wallet: auth.user.walletAddress, settings: auth.settings });
  if (!access.ok) return jsonError(access.status, access.error);

  const parsed = liveBuySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid body");
  if (parsed.data.sizeSol > liveMaxOrderSol() || parsed.data.sizeSol > tradingConfig.execution.max_order_sol) {
    return jsonError(400, "invalid body");
  }

  const result = await liveBuy(auth.user, parsed.data);
  if (!result.ok) return jsonError(result.status, result.error);
  return jsonOk({ positionId: result.positionId, signature: result.signature });
});
