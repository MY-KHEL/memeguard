import { and, eq } from "drizzle-orm";
import { schema } from "@meme-guard/db";
import type { JupiterExecuteResult, ProviderResult } from "@meme-guard/providers";
import { applyAddOnBuy, fillBuy, tradingConfig } from "@meme-guard/trading";
import type { ExitPlan, LiveBuyInput } from "@meme-guard/shared-types";
import { getDb } from "@/lib/db";
import { getProviders } from "@/lib/providers";
import { num, parseSettings } from "@/lib/auth/user";
import { asNumber, latestRisk, loadDecimals, tokenMarket } from "./execute";
import { assertLiveAccess, liveMaxOrderSol, reportTradableLive } from "./live-gates";
import { publishLive } from "./publish";

const LAMPORTS = 1_000_000_000;

/** Jupiter Success with a signature and fill amounts. Anything else stays unrecorded. */
export function acceptedLiveFill(result: JupiterExecuteResult):
  | { ok: true; signature: string; solSpent: number; tokensOutRaw: string }
  | { ok: false; error: string } {
  if (result.status !== "Success" || result.code !== 0) {
    return { ok: false, error: result.error ?? "swap not confirmed" };
  }
  if (!result.signature) return { ok: false, error: "missing signature" };
  if (!result.totalInputAmount || !result.totalOutputAmount) return { ok: false, error: "unverified fill" };
  const solSpent = Number(result.totalInputAmount) / LAMPORTS;
  if (!(solSpent > 0) || !Number.isFinite(solSpent)) return { ok: false, error: "unverified fill" };
  if (!/^\d+$/.test(result.totalOutputAmount) || result.totalOutputAmount === "0") {
    return { ok: false, error: "unverified fill" };
  }
  return { ok: true, signature: result.signature, solSpent, tokensOutRaw: result.totalOutputAmount };
}

export type ConfirmedLiveFill = {
  signature: string;
  solSpent: number;
  tokensOutRaw: string;
};

export type ConfirmLiveResult =
  | { ok: true; fill: ConfirmedLiveFill }
  | { ok: false; status: 403 | 422 | 503; error: string };

/**
 * Gate + Jupiter /execute. Does not write the DB. Fail closed on anything but a confirmed fill.
 */
export async function confirmLiveSwap(opts: {
  enabled: boolean;
  tradable: boolean;
  requestId: string;
  signedTransaction: string;
  sizeSol: number;
  execute: (args: { signedTransaction: string; requestId: string }) => Promise<ProviderResult<JupiterExecuteResult>>;
}): Promise<ConfirmLiveResult> {
  if (!opts.enabled) return { ok: false, status: 403, error: "live trading is off" };
  if (!opts.tradable) return { ok: false, status: 403, error: "not tradable" };
  if (!(opts.sizeSol > 0) || opts.sizeSol > liveMaxOrderSol()) {
    return { ok: false, status: 422, error: "order too large" };
  }
  const landed = await opts.execute({
    signedTransaction: opts.signedTransaction,
    requestId: opts.requestId,
  });
  if (!landed.ok) return { ok: false, status: 503, error: landed.error ?? "jupiter unavailable" };
  const fillOk = acceptedLiveFill(landed.data);
  if (!fillOk.ok) return { ok: false, status: 422, error: fillOk.error };
  return {
    ok: true,
    fill: { signature: fillOk.signature, solSpent: fillOk.solSpent, tokensOutRaw: fillOk.tokensOutRaw },
  };
}

export type LiveBuyResult =
  | { ok: true; positionId: string; signature: string }
  | { ok: false; status: 403 | 404 | 422 | 503; error: string };

/** Confirm on-chain via Jupiter, then record the live position. Never holds a private key. */
export async function liveBuy(user: typeof schema.users.$inferSelect, input: LiveBuyInput): Promise<LiveBuyResult> {
  const access = await assertLiveAccess({ wallet: user.walletAddress, settings: parseSettings(user.settings) });
  if (!access.ok) return access;

  const report = reportTradableLive(await latestRisk(input.mint));
  if (!report.ok) return { ok: false, status: 403, error: report.rule };

  if (!(input.sizeSol > 0) || input.sizeSol > liveMaxOrderSol()) {
    return { ok: false, status: 422, error: "order too large" };
  }

  const thesis = input.thesis.trim();
  const sellReason = input.sellReason.trim();
  if (thesis.length < tradingConfig.discipline.min_thesis_chars) {
    return { ok: false, status: 403, error: "thesis_required" };
  }
  if (sellReason.length < tradingConfig.discipline.min_sell_reason_chars) {
    return { ok: false, status: 403, error: "sell_reason_required" };
  }

  const token = await tokenMarket(input.mint);
  if (!token) return { ok: false, status: 404, error: "token not tracked" };
  const decimals = await loadDecimals(input.mint);
  if (decimals === null) return { ok: false, status: 403, error: "decimals unverified" };

  const confirmed = await confirmLiveSwap({
    enabled: true,
    tradable: true,
    requestId: input.requestId,
    signedTransaction: input.signedTransaction,
    sizeSol: input.sizeSol,
    execute: (args) => getProviders().jupiter.executeSwap(args),
  });
  if (!confirmed.ok) return confirmed;

  const { db } = getDb();
  const [prior] = await db
    .select({ positionId: schema.trades.positionId })
    .from(schema.trades)
    .where(eq(schema.trades.txSignature, confirmed.fill.signature))
    .limit(1);
  if (prior) {
    return { ok: true, positionId: prior.positionId, signature: confirmed.fill.signature };
  }

  const tokensReceived = Number(confirmed.fill.tokensOutRaw) / 10 ** decimals;
  if (!(tokensReceived > 0) || !Number.isFinite(tokensReceived)) {
    return { ok: false, status: 422, error: "unverified fill" };
  }

  const fill = fillBuy({ solIn: confirmed.fill.solSpent, tokensOut: tokensReceived, priceImpactPct: null });
  const entryUsd = asNumber(token.latestPrice) ?? 0;
  const exitPlan: ExitPlan = {
    sellReason,
    stopPct: input.stopPct,
    stopPriceUsd: entryUsd > 0 ? entryUsd * (1 - input.stopPct / 100) : null,
    ladder: input.ladder,
    fomoConfirmed: input.fomoConfirmed,
  };

  const result = await db.transaction(async (tx) => {
    const [dup] = await tx
      .select({ positionId: schema.trades.positionId })
      .from(schema.trades)
      .where(eq(schema.trades.txSignature, confirmed.fill.signature))
      .limit(1);
    if (dup) return { positionId: dup.positionId };

    const [open] = await tx
      .select()
      .from(schema.positions)
      .where(
        and(
          eq(schema.positions.userId, user.id),
          eq(schema.positions.mint, input.mint),
          eq(schema.positions.status, "open"),
          eq(schema.positions.mode, "live"),
        ),
      )
      .limit(1);

    let positionId: string;
    if (open) {
      const added = applyAddOnBuy(num(open.remainingTokens), num(open.remainingCostSol), fill);
      await tx
        .update(schema.positions)
        .set({
          remainingTokens: String(added.remainingTokens),
          remainingCostSol: String(added.remainingCostSol),
          sizeSol: String(num(open.sizeSol) + fill.solSpent),
          entryPrice: String(entryUsd || num(open.entryPrice)),
          tokenDecimals: decimals,
        })
        .where(eq(schema.positions.id, open.id));
      positionId = open.id;
    } else {
      const inserted = await tx
        .insert(schema.positions)
        .values({
          userId: user.id,
          mint: input.mint,
          mode: "live",
          entryPrice: String(entryUsd),
          sizeSol: String(fill.solSpent),
          status: "open",
          thesis,
          exitPlan,
          remainingTokens: String(fill.tokensReceived),
          remainingCostSol: String(fill.solSpent),
          tokenDecimals: decimals,
        })
        .returning({ id: schema.positions.id });
      positionId = inserted[0]!.id;
    }

    await tx.insert(schema.trades).values({
      positionId,
      side: "buy",
      price: String(fill.fillPriceSol),
      amount: String(fill.tokensReceived),
      slippagePct: null,
      txSignature: confirmed.fill.signature,
    });
    return { positionId };
  });

  await publishLive({
    type: "position.update",
    userId: user.id,
    positionId: result.positionId,
    ts: new Date().toISOString(),
  });
  return { ok: true, positionId: result.positionId, signature: confirmed.fill.signature };
}
