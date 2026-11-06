import { z } from "zod";
import { SOL_MINT } from "@meme-guard/providers";
import { looksLikeMint } from "@meme-guard/shared-types";
import { tradingConfig } from "@meme-guard/trading";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { requireUser } from "@/lib/auth/user";
import { getWebEnv } from "@/lib/env";
import { getProviders } from "@/lib/providers";
import { latestRisk, reportTradable } from "@/lib/trading/execute";
import { prepareLiveOrder } from "@/lib/trading/live-order";

export const dynamic = "force-dynamic";

const LAMPORTS = 1_000_000_000;

const bodySchema = z.object({
  mint: z.string().refine(looksLikeMint, "invalid mint"),
  sizeSol: z.number().positive().max(tradingConfig.execution.max_order_sol),
});

export const POST = withErrorBoundary("POST /api/trade/live/order", async (request: Request) => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);
  const enabled = getWebEnv().LIVE_TRADING;
  if (!enabled) return jsonError(403, "live trading is off");
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid body");
  const tradable = reportTradable(await latestRisk(parsed.data.mint)).ok;
  const amountRaw = String(Math.round(parsed.data.sizeSol * LAMPORTS));
  const result = await prepareLiveOrder({
    enabled,
    tradable,
    wallet: auth.user.walletAddress,
    build: (taker) =>
      getProviders().jupiter.buildSwapOrder({
        inputMint: SOL_MINT,
        outputMint: parsed.data.mint,
        amountRaw,
        taker,
        slippageBps: tradingConfig.quote.slippage_bps,
      }),
  });
  if (!result.ok) return jsonError(result.status, result.error);
  return jsonOk(result.order);
});
