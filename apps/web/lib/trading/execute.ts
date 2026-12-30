import { and, asc, desc, eq, sql } from "drizzle-orm";
import { schema } from "@meme-guard/db";
import { SOL_MINT } from "@meme-guard/providers";
import {
  checkLimits,
  fillBuy,
  fillSell,
  applyAddOnBuy,
  averageEntry,
  inventoryFromFills,
  tokensForPct,
  resolveLimits,
  priceImpactRefusal,
  tradingConfig,
  type LimitCheck,
  type LimitOverrides,
} from "@meme-guard/trading";
import type { ExitPlan, PaperBuyInput, PaperSellInput, ScoreBand } from "@meme-guard/shared-types";
import { getDb } from "@/lib/db";
import { getProviders, getRedis } from "@/lib/providers";
import { latestRegime } from "@/lib/regime";
import { fillPriceUsd } from "./chart-marks";
import { lockStatus, num, parseSettings, utcDate, type UserSettings } from "@/lib/auth/user";
import { publishLive } from "./publish";

const LAMPORTS = 1_000_000_000;

export function asNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** SOL paid or received by a trade: exact when saved, otherwise rebuilt from the rounded price. */
export function tradeSol(trade: { price: string; amount: string; solAmount: string | null }): number {
  return trade.solAmount === null ? num(trade.price) * num(trade.amount) : num(trade.solAmount);
}

export async function latestRisk(mint: string) {
  const { db } = getDb();
  const [row] = await db
    .select()
    .from(schema.riskReports)
    .where(eq(schema.riskReports.mint, mint))
    .orderBy(desc(schema.riskReports.ts))
    .limit(1);
  return row ?? null;
}

export type RiskReportRow = typeof schema.riskReports.$inferSelect;

export function reportTradable(
  row: RiskReportRow | null,
  now = new Date(),
  maxAgeMs?: number,
): { ok: true; band: ScoreBand | null } | { ok: false; rule: "not_tradable" | "report_stale" } {
  if (!row || row.verdict !== "PASS" || row.score === null) return { ok: false, rule: "not_tradable" };
  const limitMs = maxAgeMs ?? tradingConfig.discipline.max_report_age_minutes * 60_000;
  if (now.getTime() - row.ts.getTime() > limitMs) return { ok: false, rule: "report_stale" };
  const breakdown = row.scoreBreakdown as { band?: ScoreBand };
  return { ok: true, band: breakdown.band ?? null };
}

export async function tokenMarket(mint: string) {
  const { db } = getDb();
  const [row] = await db.select().from(schema.tokens).where(eq(schema.tokens.mint, mint)).limit(1);
  return row ?? null;
}

const DECIMALS_TTL_MS = 30 * 86_400_000;

/** A mint's decimals never change, so they are remembered instead of asked for on every trade. */
export async function loadDecimals(mint: string): Promise<number | null> {
  const key = `mg:decimals:${mint}`;
  const saved = await getRedis().get(key).catch(() => null);
  if (saved !== null && /^\d{1,2}$/.test(saved)) return Number(saved);
  const asset = await getProviders().helius.getAsset(mint);
  if (!asset.ok || asset.data.decimals === null) return null;
  await getRedis().set(key, String(asset.data.decimals), "PX", DECIMALS_TTL_MS).catch(() => undefined);
  return asset.data.decimals;
}

export async function quoteBuy(mint: string, sizeSol: number) {
  const raw = String(Math.round(sizeSol * LAMPORTS));
  return getProviders().jupiter.quoteSwap({
    inputMint: SOL_MINT,
    outputMint: mint,
    amountRaw: raw,
    slippageBps: tradingConfig.quote.slippage_bps,
    waitingUser: true,
  });
}

export async function quoteSell(mint: string, tokenAmount: number, decimals: number) {
  const raw = String(Math.round(tokenAmount * 10 ** decimals));
  return getProviders().jupiter.quoteSwap({
    inputMint: mint,
    outputMint: SOL_MINT,
    amountRaw: raw,
    slippageBps: tradingConfig.quote.slippage_bps,
    waitingUser: true,
  });
}

export interface OpenPaperPosition {
  mint: string;
  remainingTokens: number;
  remainingCostSol: number;
  priceUsd: number | null;
}

export async function openPaperPositions(userId: string): Promise<OpenPaperPosition[]> {
  const { db } = getDb();
  const rows = await db
    .select({
      mint: schema.positions.mint,
      remainingTokens: schema.positions.remainingTokens,
      remainingCostSol: schema.positions.remainingCostSol,
      priceUsd: schema.tokens.latestPrice,
    })
    .from(schema.positions)
    .leftJoin(schema.tokens, eq(schema.tokens.mint, schema.positions.mint))
    .where(and(eq(schema.positions.userId, userId), eq(schema.positions.status, "open"), eq(schema.positions.mode, "paper")));
  return rows.map((r) => ({
    mint: r.mint,
    remainingTokens: num(r.remainingTokens),
    remainingCostSol: num(r.remainingCostSol),
    priceUsd: asNumber(r.priceUsd),
  }));
}

/** Paper cash plus open positions at the latest price. Unpriced coins count at cost. */
export function equityOf(open: OpenPaperPosition[], paperBalanceSol: number, solUsd: number | null): number {
  return open.reduce((sum, p) => {
    if (p.priceUsd !== null && solUsd && solUsd > 0) return sum + p.remainingTokens * (p.priceUsd / solUsd);
    return sum + p.remainingCostSol;
  }, paperBalanceSol);
}

export async function equityFor(userId: string, paperBalanceSol: number, solUsd: number | null): Promise<number> {
  return equityOf(await openPaperPositions(userId), paperBalanceSol, solUsd);
}

const SOL_PRICE_KEY = "mg:solusd";
const SOL_PRICE_FALLBACK_MS = 5 * 60_000;

/** Dollar price of SOL. If the source is down, the last price from the past five minutes. */
export async function solUsdPrice(): Promise<number | null> {
  const res = await getProviders().dexscreener.getTokens("solana", [SOL_MINT], { waitingUser: true });
  const fresh = res.ok ? asNumber(res.data.find((p) => p.priceUsd)?.priceUsd) : null;
  if (fresh !== null && fresh > 0) {
    if (res.ok && !res.fromCache) await getRedis().set(SOL_PRICE_KEY, String(fresh), "PX", SOL_PRICE_FALLBACK_MS).catch(() => undefined);
    return fresh;
  }
  const last = asNumber(await getRedis().get(SOL_PRICE_KEY).catch(() => null));
  return last !== null && last > 0 ? last : null;
}

export async function buildLimitCheck(opts: {
  user: typeof schema.users.$inferSelect;
  settings: UserSettings;
  mint: string;
  sizeSol: number;
  marketCapUsd: number | null;
  band: ScoreBand | null;
  thesis?: string;
  sellReason?: string;
  priceChange1hPct?: number | null;
  fomoConfirmed?: boolean;
}): Promise<LimitCheck> {
  const [solUsd, open, regime] = await Promise.all([solUsdPrice(), openPaperPositions(opts.user.id), latestRegime()]);
  const paper = num(opts.user.paperBalanceSol);
  const equity = equityOf(open, paper, solUsd);
  const locks = lockStatus(opts.settings, equity);
  return checkLimits(
    {
      paperBalanceSol: paper,
      equitySol: equity,
      dayStartEquitySol: locks.dayStartEquitySol,
      openPositions: open,
      lastLosingTradeAt: opts.settings.lastLosingTradeAt ? new Date(opts.settings.lastLosingTradeAt) : null,
      now: new Date(),
      regime,
    },
    {
      mint: opts.mint,
      sizeSol: opts.sizeSol,
      marketCapUsd: opts.marketCapUsd,
      scoreBand: opts.band,
      thesis: opts.thesis,
      sellReason: opts.sellReason,
      priceChange1hPct: opts.priceChange1hPct,
      fomoConfirmed: opts.fomoConfirmed,
    },
    opts.settings.limits,
  );
}

export async function paperBuy(user: typeof schema.users.$inferSelect, settings: UserSettings, input: PaperBuyInput) {
  // Everything slow runs together. The checks below still all have to pass before anything is saved.
  const pendingQuote = quoteBuy(input.mint, input.sizeSol);
  const pendingDecimals = loadDecimals(input.mint);
  const pendingSolUsd = solUsdPrice();
  // An early refusal returns without waiting for these.
  for (const pending of [pendingQuote, pendingDecimals, pendingSolUsd]) pending.catch(() => undefined);

  const [risk, token] = await Promise.all([latestRisk(input.mint), tokenMarket(input.mint)]);
  const report = reportTradable(risk);
  if (!report.ok) return { ok: false as const, status: 403, error: report.rule };
  if (!token) return { ok: false as const, status: 404, error: "token not tracked" };

  const limits = await buildLimitCheck({
    user,
    settings,
    mint: input.mint,
    sizeSol: input.sizeSol,
    marketCapUsd: asNumber(token.latestMarketCap),
    band: report.band,
    thesis: input.thesis,
    sellReason: input.sellReason,
    priceChange1hPct: asNumber(token.latestPriceChange1h),
    fomoConfirmed: input.fomoConfirmed,
  });
  if (!limits.ok) {
    return { ok: false as const, status: 403, error: "limit", violations: limits.violations, applied: limits.applied };
  }

  const quote = await pendingQuote;
  if (!quote.ok) return { ok: false as const, status: 503, error: "quote unavailable" };
  if (!quote.data.quoted || !quote.data.outAmountLamports) return { ok: false as const, status: 403, error: "no route" };
  if (priceImpactRefusal(quote.data.priceImpactPct, tradingConfig.quote.max_price_impact_pct)) {
    return { ok: false as const, status: 403, error: "price impact", violations: [{ rule: "price_impact", value: quote.data.priceImpactPct, threshold: tradingConfig.quote.max_price_impact_pct, result: "fail" as const }] };
  }

  const decimals = await pendingDecimals;
  if (decimals === null) return { ok: false as const, status: 403, error: "decimals unverified" };
  const tokensReceived = Number(quote.data.outAmountLamports) / 10 ** decimals;
  const fill = fillBuy({ solIn: input.sizeSol, tokensOut: tokensReceived, priceImpactPct: quote.data.priceImpactPct });
  const marketUsd = asNumber(token.latestPrice);
  const paidUsd = fillPriceUsd(fill.fillPriceSol, await pendingSolUsd);
  const entryUsd = paidUsd ?? marketUsd ?? 0;
  const stopAt = (entry: number, stopPct: number) => (entry > 0 ? entry * (1 - stopPct / 100) : null);
  const exitPlan: ExitPlan = {
    sellReason: input.sellReason.trim(),
    stopPct: input.stopPct,
    stopPriceUsd: stopAt(entryUsd, input.stopPct),
    ladder: input.ladder,
    fomoConfirmed: input.fomoConfirmed,
  };

  const { db } = getDb();
  const result = await db.transaction(async (tx) => {
    const locked = await tx.execute<{ paper_balance_sol: string; settings: unknown }>(sql`
      select paper_balance_sol, settings from users where id = ${user.id}::uuid for update
    `);
    const row = [...locked][0];
    const cash = num(row?.paper_balance_sol);
    if (cash < input.sizeSol) return { ok: false as const, error: "insufficient_balance" };
    const nextCash = cash - input.sizeSol;
    const nextSettings = nextDailySettings(parseSettings(row?.settings), cash, utcDate());

    await tx
      .update(schema.users)
      .set({ paperBalanceSol: String(nextCash), settings: nextSettings })
      .where(eq(schema.users.id, user.id));

    const [open] = await tx
      .select()
      .from(schema.positions)
      .where(and(eq(schema.positions.userId, user.id), eq(schema.positions.mint, input.mint), eq(schema.positions.status, "open"), eq(schema.positions.mode, "paper")))
      .limit(1);

    let positionId: string;
    if (open) {
      const added = applyAddOnBuy(num(open.remainingTokens), num(open.remainingCostSol), fill);
      const entry = averageEntry(
        { tokens: num(open.remainingTokens), price: num(open.entryPrice) },
        { tokens: fill.tokensReceived, price: entryUsd },
      );
      const plan = open.exitPlan as ExitPlan;
      await tx
        .update(schema.positions)
        .set({
          remainingTokens: String(added.remainingTokens),
          remainingCostSol: String(added.remainingCostSol),
          sizeSol: String(num(open.sizeSol) + fill.solSpent),
          entryPrice: String(entry),
          exitPlan: { ...plan, stopPriceUsd: stopAt(entry, num(plan.stopPct)) },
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
          mode: "paper",
          entryPrice: String(entryUsd),
          sizeSol: String(fill.solSpent),
          status: "open",
          thesis: input.thesis.trim(),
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
      slippagePct: fill.priceImpactPct === null ? null : String(fill.priceImpactPct),
      priceUsd: paidUsd === null ? null : String(paidUsd),
      marketPriceUsd: marketUsd === null ? null : String(marketUsd),
      solAmount: String(fill.solSpent),
    });
    return { ok: true as const, positionId, paperBalanceSol: nextCash };
  });

  if (!result.ok) return { ok: false as const, status: 403, error: result.error };
  await publishLive({ type: "position.update", userId: user.id, positionId: result.positionId, ts: new Date().toISOString() });
  return { ok: true as const, positionId: result.positionId, paperBalanceSol: result.paperBalanceSol };
}

/** Tokens a sell request means, or null when it names no amount or more than is held. */
function sellAmount(input: PaperSellInput, remaining: number, decimals: number): number | null {
  const amount = input.close ? remaining : input.sellPct !== undefined ? tokensForPct(remaining, input.sellPct, decimals) : input.tokenAmount;
  return amount !== undefined && amount > 0 && amount <= remaining ? amount : null;
}

export async function paperSell(user: typeof schema.users.$inferSelect, input: PaperSellInput) {
  const { db } = getDb();
  const [pos] = await db
    .select({ position: schema.positions, marketUsd: schema.tokens.latestPrice })
    .from(schema.positions)
    .leftJoin(schema.tokens, eq(schema.tokens.mint, schema.positions.mint))
    .where(and(eq(schema.positions.id, input.positionId), eq(schema.positions.userId, user.id), eq(schema.positions.mode, "paper")))
    .limit(1)
    .then((rows) => rows.map((r) => ({ ...r.position, marketUsd: asNumber(r.marketUsd) })));
  if (!pos || pos.status !== "open") return { ok: false as const, status: 404, error: "position not open" };
  const remaining = num(pos.remainingTokens);
  const amount = sellAmount(input, remaining, pos.tokenDecimals);
  if (amount === null) return { ok: false as const, status: 400, error: "invalid amount" };

  const [quote, solUsd] = await Promise.all([quoteSell(pos.mint, amount, pos.tokenDecimals), solUsdPrice()]);
  if (!quote.ok) return { ok: false as const, status: 503, error: "quote unavailable" };
  if (!quote.data.quoted || !quote.data.outAmountLamports) return { ok: false as const, status: 403, error: "no route" };
  const solOut = Number(quote.data.outAmountLamports) / LAMPORTS;
  const fill = fillSell({ tokensIn: amount, solOut, priceImpactPct: quote.data.priceImpactPct }, remaining, num(pos.remainingCostSol));
  const receivedUsd = fillPriceUsd(fill.fillPriceSol, solUsd);
  const remainingTokens = remaining - fill.tokensSold;
  const closed = remainingTokens <= 1e-12;

  const result = await db.transaction(async (tx) => {
    const locked = await tx.execute<{ paper_balance_sol: string; settings: unknown }>(sql`
      select paper_balance_sol, settings from users where id = ${user.id}::uuid for update
    `);
    const row = [...locked][0];
    // The quote was for the position as read above. If another sell or buy got in first, start over.
    const [current] = await tx.select().from(schema.positions).where(eq(schema.positions.id, pos.id)).for("update").limit(1);
    if (current?.status !== "open" || current.remainingTokens !== pos.remainingTokens || current.remainingCostSol !== pos.remainingCostSol) {
      return { ok: false as const };
    }

    const cash = num(row?.paper_balance_sol);
    const nextCash = cash + fill.solReceived;
    const nextSettings = nextDailySettings(parseSettings(row?.settings), cash, utcDate());

    await tx.insert(schema.trades).values({
      positionId: pos.id,
      side: "sell",
      price: String(fill.fillPriceSol),
      amount: String(fill.tokensSold),
      slippagePct: fill.priceImpactPct === null ? null : String(fill.priceImpactPct),
      priceUsd: receivedUsd === null ? null : String(receivedUsd),
      marketPriceUsd: pos.marketUsd === null ? null : String(pos.marketUsd),
      solAmount: String(fill.solReceived),
    });
    await tx
      .update(schema.positions)
      .set({
        remainingTokens: String(closed ? 0 : remainingTokens),
        remainingCostSol: String(closed ? 0 : fill.remainingCostSol),
        status: closed ? "closed" : "open",
        closedAt: closed ? new Date() : null,
      })
      .where(eq(schema.positions.id, pos.id));

    if (closed) {
      // The whole trade decides win or loss, not only this last sale.
      const legs = await tx
        .select({ side: schema.trades.side, price: schema.trades.price, amount: schema.trades.amount, solAmount: schema.trades.solAmount })
        .from(schema.trades)
        .where(eq(schema.trades.positionId, pos.id))
        .orderBy(asc(schema.trades.ts));
      const total = inventoryFromFills(legs.map((t) => ({ side: t.side, tokens: num(t.amount), sol: tradeSol(t) }))).realizedPnlSol;
      if (total < 0) nextSettings.lastLosingTradeAt = new Date().toISOString();
      const invested = num(pos.sizeSol);
      const pct = invested > 0 ? (total / invested) * 100 : 0;
      await tx.insert(schema.journalEntries).values({
        userId: user.id,
        positionId: pos.id,
        thesis: pos.thesis,
        outcomeNotes: `Closed paper. Realized ${total.toFixed(4)} SOL (${pct.toFixed(1)}%). Stops on thin liquidity can slip.`,
      });
    }
    await tx.update(schema.users).set({ paperBalanceSol: String(nextCash), settings: nextSettings }).where(eq(schema.users.id, user.id));
    return { ok: true as const, nextCash };
  });
  if (!result.ok) return { ok: false as const, status: 409, error: "position changed" };

  await publishLive({ type: "position.update", userId: user.id, positionId: pos.id, ts: new Date().toISOString() });
  return { ok: true as const, positionId: pos.id, closed, paperBalanceSol: result.nextCash };
}

function nextDailySettings(settings: UserSettings, equityHint: number, day: string): UserSettings {
  const dailyLoss = settings.dailyLoss?.date === day ? settings.dailyLoss : { date: day, startEquitySol: equityHint };
  return { ...settings, dailyLoss };
}

export function overridesFromBody(raw: unknown): LimitOverrides | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  return resolveLimits(raw as LimitOverrides);
}
