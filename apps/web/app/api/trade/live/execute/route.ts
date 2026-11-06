import { liveBuySchema } from "@meme-guard/shared-types";
import { tradingConfig } from "@meme-guard/trading";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { requireUser } from "@/lib/auth/user";
import { getWebEnv } from "@/lib/env";
import { liveBuy } from "@/lib/trading/live-execute";

export const dynamic = "force-dynamic";

export const POST = withErrorBoundary("POST /api/trade/live/execute", async (request: Request) => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);
  if (!getWebEnv().LIVE_TRADING) return jsonError(403, "live trading is off");

  const parsed = liveBuySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid body");
  if (parsed.data.sizeSol > tradingConfig.execution.max_order_sol) {
    return jsonError(400, "invalid body");
  }

  const result = await liveBuy(auth.user, parsed.data);
  if (!result.ok) return jsonError(result.status, result.error);
  return jsonOk({ positionId: result.positionId, signature: result.signature });
});
