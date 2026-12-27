import { z } from "zod";
import { SOL_MINT } from "@meme-guard/providers";
import { looksLikeMint } from "@meme-guard/shared-types";
import { tradingConfig } from "@meme-guard/trading";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { requireUser } from "@/lib/auth/user";
import { getProviders } from "@/lib/providers";
import { latestRisk, loadDecimals } from "@/lib/trading/execute";
import { assertLiveAccess, liveMaxOrderSol, reportTradableLive } from "@/lib/trading/live-gates";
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

  const access = await assertLiveAccess({ wallet: auth.user.walletAddress, settings: auth.settings });
  if (!access.ok) return jsonError(access.status, access.error);

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid body");
  if (parsed.data.sizeSol > liveMaxOrderSol()) return jsonError(422, "order too large");

  const report = reportTradableLive(await latestRisk(parsed.data.mint));
  if (!report.ok) return jsonError(403, report.rule);

  // Pre-trade sell simulation (~1 whole token in base units) before the user signs a buy.
  const decimals = await loadDecimals(parsed.data.mint);
  if (decimals === null) return jsonError(403, "decimals unverified");
  const sellSim = await getProviders().jupiter.simulateSell({
    mint: parsed.data.mint,
    amountRaw: String(10 ** Math.min(decimals, 9)),
  });
  if (!sellSim.ok || !sellSim.data.quoted) return jsonError(403, "sell simulation failed");
  const impactCap = tradingConfig.quote.max_price_impact_pct;
  if (sellSim.data.priceImpactPct !== null && sellSim.data.priceImpactPct > impactCap) {
    return jsonError(422, "sell simulation impact too high");
  }

  const amountRaw = String(Math.round(parsed.data.sizeSol * LAMPORTS));
  const priorityFee = tradingConfig.live.priority_fee_lamports;
  const result = await prepareLiveOrder({
    enabled: true,
    tradable: true,
    wallet: auth.user.walletAddress,
    build: (taker) =>
      getProviders().jupiter.buildSwapOrder({
        inputMint: SOL_MINT,
        outputMint: parsed.data.mint,
        amountRaw,
        taker,
        slippageBps: tradingConfig.quote.slippage_bps,
        priorityFeeLamports: priorityFee > 0 ? priorityFee : undefined,
      }),
  });
  if (!result.ok) return jsonError(result.status, result.error);
  return jsonOk(result.order);
});
