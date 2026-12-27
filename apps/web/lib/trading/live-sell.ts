import { and, eq, sql } from "drizzle-orm";
import { schema } from "@meme-guard/db";
import type { JupiterExecuteResult, ProviderResult } from "@meme-guard/providers";
import { fillSell } from "@meme-guard/trading";
import type { LiveSellInput } from "@meme-guard/shared-types";
import { getDb } from "@/lib/db";
import { getProviders } from "@/lib/providers";
import { num, parseSettings, utcDate, type UserSettings } from "@/lib/auth/user";
import { assertLiveAccess, reportTradableLive } from "./live-gates";
import { latestRisk, loadDecimals } from "./execute";
import { publishLive } from "./publish";

const LAMPORTS = 1_000_000_000;

/** Sell: totalInputAmount = tokens in, totalOutputAmount = SOL out (lamports). */
export function acceptedLiveSellFill(result: JupiterExecuteResult):
  | { ok: true; signature: string; solReceived: number; tokensInRaw: string }
  | { ok: false; error: string } {
  if (result.status !== "Success" || result.code !== 0) {
    return { ok: false, error: result.error ?? "swap not confirmed" };
  }
  if (!result.signature) return { ok: false, error: "missing signature" };
  if (!result.totalInputAmount || !result.totalOutputAmount) return { ok: false, error: "unverified fill" };
  if (!/^\d+$/.test(result.totalInputAmount) || result.totalInputAmount === "0") {
    return { ok: false, error: "unverified fill" };
  }
  const solReceived = Number(result.totalOutputAmount) / LAMPORTS;
  if (!(solReceived > 0) || !Number.isFinite(solReceived)) return { ok: false, error: "unverified fill" };
  return {
    ok: true,
    signature: result.signature,
    solReceived,
    tokensInRaw: result.totalInputAmount,
  };
}

export type ConfirmLiveSellResult =
  | { ok: true; fill: { signature: string; solReceived: number; tokensInRaw: string } }
  | { ok: false; status: 403 | 422 | 503; error: string };

export async function confirmLiveSellSwap(opts: {
  requestId: string;
  signedTransaction: string;
  execute: (args: { signedTransaction: string; requestId: string }) => Promise<ProviderResult<JupiterExecuteResult>>;
}): Promise<ConfirmLiveSellResult> {
  const landed = await opts.execute({
    signedTransaction: opts.signedTransaction,
    requestId: opts.requestId,
  });
  if (!landed.ok) return { ok: false, status: 503, error: landed.error ?? "jupiter unavailable" };
  const fillOk = acceptedLiveSellFill(landed.data);
  if (!fillOk.ok) return { ok: false, status: 422, error: fillOk.error };
  return { ok: true, fill: fillOk };
}

export type LiveSellResult =
  | { ok: true; positionId: string; signature: string; closed: boolean }
  | { ok: false; status: 403 | 404 | 422 | 503; error: string };

/**
 * Confirm on-chain sell, then update the live position.
 * Re-checks freshness / kill switch / allowlist at execute time.
 */
export async function liveSell(
  user: typeof schema.users.$inferSelect,
  settings: UserSettings,
  input: LiveSellInput,
): Promise<LiveSellResult> {
  const access = await assertLiveAccess({ wallet: user.walletAddress, settings });
  if (!access.ok) return access;

  const { db } = getDb();
  const [pos] = await db
    .select()
    .from(schema.positions)
    .where(
      and(
        eq(schema.positions.id, input.positionId),
        eq(schema.positions.userId, user.id),
        eq(schema.positions.mode, "live"),
      ),
    )
    .limit(1);
  if (!pos || pos.status !== "open") return { ok: false, status: 404, error: "position not open" };

  const report = reportTradableLive(await latestRisk(pos.mint));
  if (!report.ok) return { ok: false, status: 403, error: report.rule };

  const remaining = num(pos.remainingTokens);
  const amount = input.close || !input.tokenAmount ? remaining : input.tokenAmount;
  if (!(amount > 0) || amount > remaining + 1e-12) return { ok: false, status: 422, error: "invalid amount" };

  const decimals = pos.tokenDecimals ?? (await loadDecimals(pos.mint));
  if (decimals === null || decimals === undefined) return { ok: false, status: 403, error: "decimals unverified" };

  const confirmed = await confirmLiveSellSwap({
    requestId: input.requestId,
    signedTransaction: input.signedTransaction,
    execute: (args) => getProviders().jupiter.executeSwap(args),
  });
  if (!confirmed.ok) return confirmed;

  const [dup] = await db
    .select({ positionId: schema.trades.positionId })
    .from(schema.trades)
    .where(eq(schema.trades.txSignature, confirmed.fill.signature))
    .limit(1);
  if (dup) {
    return { ok: true, positionId: dup.positionId, signature: confirmed.fill.signature, closed: false };
  }

  const fill = fillSell(
    { tokensIn: amount, solOut: confirmed.fill.solReceived, priceImpactPct: null },
    remaining,
    num(pos.remainingCostSol),
  );
  const remainingTokens = remaining - fill.tokensSold;
  const closed = remainingTokens <= 1e-12;

  await db.transaction(async (tx) => {
    const locked = await tx.execute<{ settings: unknown }>(sql`
      select settings from users where id = ${user.id}::uuid for update
    `);
    const row = [...locked][0];
    const liveSettings = parseSettings(row?.settings);
    const nextSettings = { ...liveSettings } as UserSettings;
    if (closed && fill.realizedPnlSol < 0) nextSettings.lastLosingTradeAt = new Date().toISOString();
    const day = utcDate();
    if (!nextSettings.dailyLoss || nextSettings.dailyLoss.date !== day) {
      nextSettings.dailyLoss = { date: day, startEquitySol: 0 };
    }

    await tx.update(schema.users).set({ settings: nextSettings }).where(eq(schema.users.id, user.id));
    await tx
      .update(schema.positions)
      .set({
        remainingTokens: String(closed ? 0 : remainingTokens),
        remainingCostSol: String(closed ? 0 : fill.remainingCostSol),
        status: closed ? "closed" : "open",
        closedAt: closed ? new Date() : null,
      })
      .where(eq(schema.positions.id, pos.id));
    await tx.insert(schema.trades).values({
      positionId: pos.id,
      side: "sell",
      price: String(fill.fillPriceSol),
      amount: String(fill.tokensSold),
      slippagePct: null,
      txSignature: confirmed.fill.signature,
    });
    if (closed) {
      await tx.insert(schema.journalEntries).values({
        userId: user.id,
        positionId: pos.id,
        thesis: pos.thesis,
        outcomeNotes: `Closed live. Realized ${fill.realizedPnlSol.toFixed(4)} SOL. Stops on thin liquidity can slip.`,
      });
    }
  });

  await publishLive({
    type: "position.update",
    userId: user.id,
    positionId: pos.id,
    ts: new Date().toISOString(),
  });
  return { ok: true, positionId: pos.id, signature: confirmed.fill.signature, closed };
}
