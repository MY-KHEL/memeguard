import { SOL_MINT } from "@meme-guard/providers";
import { tradingConfig } from "@meme-guard/trading";
import { and, eq } from "drizzle-orm";
import { schema } from "@meme-guard/db";
import { jsonError, jsonOk, withErrorBoundary } from "@/lib/api-response";
import { num, requireUser } from "@/lib/auth/user";
import { getDb } from "@/lib/db";
import { getProviders } from "@/lib/providers";
import { latestRisk, loadDecimals } from "@/lib/trading/execute";
import { assertLiveAccess, reportTradableLive } from "@/lib/trading/live-gates";
import { prepareLiveOrder } from "@/lib/trading/live-order";

export const dynamic = "force-dynamic";

/**
 * Builds unsigned sell orders for every open live position (slippage-respecting).
 * Client signs each and posts to /api/trade/live/sell/execute.
 */
export const POST = withErrorBoundary("POST /api/trade/live/exit-all", async () => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);

  const access = await assertLiveAccess({ wallet: auth.user.walletAddress, settings: auth.settings });
  if (!access.ok) return jsonError(access.status, access.error);

  const { db } = getDb();
  const positions = await db
    .select()
    .from(schema.positions)
    .where(
      and(
        eq(schema.positions.userId, auth.user.id),
        eq(schema.positions.mode, "live"),
        eq(schema.positions.status, "open"),
      ),
    );

  const orders: Array<{
    positionId: string;
    mint: string;
    tokenAmount: number;
    transaction: string;
    requestId: string;
    priceImpactPct: number | null;
    slippageBps: number;
    inAmountLamports: string | null;
    outAmountLamports: string | null;
  }> = [];
  const skipped: Array<{ positionId: string; mint: string; error: string }> = [];
  const priorityFee = tradingConfig.live.priority_fee_lamports;

  for (const pos of positions) {
    const report = reportTradableLive(await latestRisk(pos.mint));
    if (!report.ok) {
      skipped.push({ positionId: pos.id, mint: pos.mint, error: report.rule });
      continue;
    }
    const amount = num(pos.remainingTokens);
    if (!(amount > 0)) {
      skipped.push({ positionId: pos.id, mint: pos.mint, error: "empty position" });
      continue;
    }
    const decimals = pos.tokenDecimals ?? (await loadDecimals(pos.mint));
    if (decimals === null || decimals === undefined) {
      skipped.push({ positionId: pos.id, mint: pos.mint, error: "decimals unverified" });
      continue;
    }
    const amountRaw = String(Math.round(amount * 10 ** decimals));
    const result = await prepareLiveOrder({
      enabled: true,
      tradable: true,
      side: "sell",
      wallet: auth.user.walletAddress,
      build: (taker) =>
        getProviders().jupiter.buildSwapOrder({
          inputMint: pos.mint,
          outputMint: SOL_MINT,
          amountRaw,
          taker,
          slippageBps: tradingConfig.quote.slippage_bps,
          priorityFeeLamports: priorityFee > 0 ? priorityFee : undefined,
        }),
    });
    if (!result.ok) {
      skipped.push({ positionId: pos.id, mint: pos.mint, error: result.error });
      continue;
    }
    orders.push({
      positionId: pos.id,
      mint: pos.mint,
      tokenAmount: amount,
      transaction: result.order.transaction,
      requestId: result.order.requestId,
      priceImpactPct: result.order.priceImpactPct,
      slippageBps: result.order.slippageBps,
      inAmountLamports: result.order.inAmountLamports,
      outAmountLamports: result.order.outAmountLamports,
    });
  }

  return jsonOk({ orders, skipped, slippageBps: tradingConfig.quote.slippage_bps });
});
