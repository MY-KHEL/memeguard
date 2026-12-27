import { SOL_MINT } from "@meme-guard/providers";
import { liveSellOrderSchema } from "@meme-guard/shared-types";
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

export const POST = withErrorBoundary("POST /api/trade/live/sell/order", async (request: Request) => {
  const auth = await requireUser();
  if (!auth.ok) return jsonError(auth.status, auth.error);

  const access = await assertLiveAccess({ wallet: auth.user.walletAddress, settings: auth.settings });
  if (!access.ok) return jsonError(access.status, access.error);

  const parsed = liveSellOrderSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError(400, "invalid body");

  const { db } = getDb();
  const [pos] = await db
    .select()
    .from(schema.positions)
    .where(
      and(
        eq(schema.positions.id, parsed.data.positionId),
        eq(schema.positions.userId, auth.user.id),
        eq(schema.positions.mode, "live"),
      ),
    )
    .limit(1);
  if (!pos || pos.status !== "open") return jsonError(404, "position not open");

  const report = reportTradableLive(await latestRisk(pos.mint));
  if (!report.ok) return jsonError(403, report.rule);

  const remaining = num(pos.remainingTokens);
  const amount = parsed.data.close || !parsed.data.tokenAmount ? remaining : parsed.data.tokenAmount;
  if (!(amount > 0) || amount > remaining + 1e-12) return jsonError(400, "invalid amount");

  const decimals = pos.tokenDecimals ?? (await loadDecimals(pos.mint));
  if (decimals === null || decimals === undefined) return jsonError(403, "decimals unverified");

  const amountRaw = String(Math.round(amount * 10 ** decimals));
  const priorityFee = tradingConfig.live.priority_fee_lamports;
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
  if (!result.ok) return jsonError(result.status, result.error);
  return jsonOk({ ...result.order, positionId: pos.id, mint: pos.mint, tokenAmount: amount });
});
