import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { schema } from "@meme-guard/db";
import { applyRegimeToLimits, inventoryFromFills, markPosition, resolveLimits, sellingCostSol, tradingConfig, type FillLeg } from "@meme-guard/trading";
import { latestRegime } from "@/lib/regime";
import { exitPlanSchema, type ExitPlan, type PortfolioResponse, type PositionDto } from "@meme-guard/shared-types";
import { getDb } from "@/lib/db";
import { lockStatus, num, type UserSettings } from "@/lib/auth/user";
import { asNumber, equityOf, openPaperPositions, solUsdPrice, tradeSol } from "./execute";

function planOf(raw: unknown): ExitPlan {
  const parsed = exitPlanSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return {
    sellReason: typeof raw === "object" && raw && "sellReason" in raw ? String((raw as { sellReason: unknown }).sellReason) : "",
    stopPct: tradingConfig.exit_plan.default_stop_pct,
    stopPriceUsd: null,
    ladder: tradingConfig.exit_plan.default_ladder.map((s) => ({ multiple: s.multiple, sellPct: s.sell_pct })),
  };
}

type TradeRow = Pick<typeof schema.trades.$inferSelect, "positionId" | "side" | "price" | "amount" | "priceUsd" | "marketPriceUsd" | "solAmount" | "ts">;

/** Token-weighted market price at the buys, or null when any buy was saved without one. */
function marketEntry(buys: TradeRow[]): number | null {
  let tokens = 0;
  let value = 0;
  for (const buy of buys) {
    const price = asNumber(buy.marketPriceUsd);
    // Without the paid price, entry_price is itself the market price, so there is nothing to compare.
    if (price === null || buy.priceUsd === null) return null;
    tokens += num(buy.amount);
    value += num(buy.amount) * price;
  }
  return tokens > 0 ? value / tokens : null;
}

/** All positions of a user, or only one of them. */
async function loadPositions(userId: string, solUsd: number | null, positionId?: string): Promise<PositionDto[]> {
  const { db } = getDb();
  const mine = positionId ? and(eq(schema.positions.userId, userId), eq(schema.positions.id, positionId)) : eq(schema.positions.userId, userId);
  const rows = await db
    .select({
      position: schema.positions,
      symbol: schema.tokens.symbol,
      name: schema.tokens.name,
      imageUrl: schema.tokens.imageUrl,
      priceUsd: schema.tokens.latestPrice,
    })
    .from(schema.positions)
    .innerJoin(schema.tokens, eq(schema.tokens.mint, schema.positions.mint))
    .where(mine)
    .orderBy(desc(schema.positions.openedAt));
  if (rows.length === 0) return [];

  const mints = [...new Set(rows.map((row) => row.position.mint))];
  const [bands, tradeRows] = await Promise.all([
    // One index lookup per coin. Reading every report took seconds and grew with each risk check.
    db.execute<{ mint: string; band: PositionDto["scoreBand"] }>(sql`
      select m.mint, latest.band
      from unnest(array[${sql.join(mints.map((mint) => sql`${mint}`), sql`, `)}]::text[]) as m(mint)
      cross join lateral (
        select r.score_breakdown->>'band' as band from risk_reports r where r.mint = m.mint order by r.ts desc limit 1
      ) latest
    `),
    // Ascending ts so inventoryFromFills sees buys before later sells.
    db
      .select({
        positionId: schema.trades.positionId,
        side: schema.trades.side,
        price: schema.trades.price,
        amount: schema.trades.amount,
        priceUsd: schema.trades.priceUsd,
        marketPriceUsd: schema.trades.marketPriceUsd,
        solAmount: schema.trades.solAmount,
        ts: schema.trades.ts,
      })
      .from(schema.trades)
      .where(inArray(schema.trades.positionId, rows.map((row) => row.position.id)))
      .orderBy(asc(schema.trades.ts)),
  ]);
  const bandByMint = new Map([...bands].map((row) => [row.mint, row.band]));
  const tradesByPosition = new Map<string, TradeRow[]>();
  for (const trade of tradeRows) {
    if (!(num(trade.price) > 0) || !(num(trade.amount) > 0)) continue;
    tradesByPosition.set(trade.positionId, [...(tradesByPosition.get(trade.positionId) ?? []), trade]);
  }

  return rows.map(({ position: p, symbol, name, imageUrl, priceUsd }) => {
    const remainingTokens = num(p.remainingTokens);
    const remainingCost = num(p.remainingCostSol);
    const px = asNumber(priceUsd);
    const markSol = px !== null && solUsd && solUsd > 0 ? px / solUsd : null;
    const trades = tradesByPosition.get(p.id) ?? [];
    const buys = trades.filter((t) => t.side === "buy");
    const sells = trades.filter((t) => t.side === "sell");
    const legs: FillLeg[] = trades.map((t) => ({ side: t.side, sol: tradeSol(t), tokens: num(t.amount) }));
    const realizedPnlSol = legs.length > 0 ? inventoryFromFills(legs).realizedPnlSol : null;
    const pnl = markSol !== null ? markPosition(remainingTokens, remainingCost, markSol, realizedPnlSol ?? 0) : null;
    const plan = planOf(p.exitPlan);
    const entryUsd = num(p.entryPrice);
    const lastSell = sells.at(-1) ?? null;
    const isOpen = p.status === "open";
    return {
      id: p.id,
      mint: p.mint,
      symbol,
      name,
      imageUrl,
      mode: p.mode,
      status: p.status,
      thesis: p.thesis,
      exitPlan: plan,
      entryPriceUsd: entryUsd,
      entryMarketPriceUsd: marketEntry(buys),
      exitPriceUsd: lastSell ? asNumber(lastSell.priceUsd) : null,
      exitAt: lastSell?.ts.toISOString() ?? null,
      sizeSol: num(p.sizeSol),
      boughtTokens: buys.reduce((sum, t) => sum + num(t.amount), 0),
      remainingTokens,
      remainingCostSol: remainingCost,
      markPriceUsd: px,
      markValueSol: pnl?.markValueSol ?? null,
      unrealizedPnlSol: isOpen ? (pnl?.unrealizedPnlSol ?? null) : null,
      unrealizedPct: isOpen ? (pnl?.unrealizedPct ?? null) : null,
      realizedPnlSol,
      sellingCostSol: sellingCostSol(
        sells.map((t) => ({ sol: tradeSol(t), priceUsd: asNumber(t.priceUsd), marketPriceUsd: asNumber(t.marketPriceUsd) })),
      ),
      scoreBand: bandByMint.get(p.mint) ?? null,
      stopHit: isOpen && plan.stopPriceUsd !== null && px !== null && px <= plan.stopPriceUsd,
      ladderHits: plan.ladder.filter((step) => isOpen && px !== null && entryUsd > 0 && px >= entryUsd * step.multiple).map((step) => step.multiple),
      recheck:
        isOpen &&
        !plan.recheckAckedAt &&
        pnl !== null &&
        pnl.unrealizedPct !== null &&
        pnl.unrealizedPct >= tradingConfig.discipline.recheck_unrealized_pct,
      openedAt: p.openedAt.toISOString(),
      closedAt: p.closedAt ? p.closedAt.toISOString() : null,
    };
  });
}

/** One position as it is right now, for the reply to a buy or sell. */
export async function loadPosition(userId: string, positionId: string): Promise<PositionDto | null> {
  const [position] = await loadPositions(userId, await solUsdPrice(), positionId);
  return position ?? null;
}

export async function loadPortfolio(user: typeof schema.users.$inferSelect, settings: UserSettings): Promise<PortfolioResponse> {
  const solUsd = await solUsdPrice();
  const [items, openPaper, regime] = await Promise.all([loadPositions(user.id, solUsd), openPaperPositions(user.id), latestRegime()]);
  const paper = num(user.paperBalanceSol);
  const equity = equityOf(openPaper, paper, solUsd);
  const locks = lockStatus(settings, equity);
  const open = items.filter((i) => i.status === "open");
  return {
    paperBalanceSol: paper,
    equitySol: equity,
    exposureSol: open.reduce((s, i) => s + (i.markValueSol ?? i.remainingCostSol), 0),
    dailyLossLocked: locks.dailyLossLocked,
    cooldownUntil: locks.cooldownUntil,
    limits: applyRegimeToLimits(resolveLimits(settings.limits), regime),
    open,
    closed: items.filter((i) => i.status === "closed"),
  };
}
