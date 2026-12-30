import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createDb, schema, type DbHandle } from "@meme-guard/db";

/**
 * The paper money path against a real Postgres, where row locks matter.
 * Runs only when TEST_DATABASE_URL points at a migrated database made for tests.
 * It empties tables, so the database name must contain "test".
 */
const url = process.env.TEST_DATABASE_URL;
if (url && !new URL(url).pathname.includes("test")) throw new Error("TEST_DATABASE_URL must name a test database");
const MINT = "4DQuaTikwvKPQVm6rnsAz6WuccXS6tLgdhsyNguupump";
const SOL = "So11111111111111111111111111111111111111112";
const SOL_USD = 60;

const market = vi.hoisted(() => ({ handle: null as unknown, tokenPriceSol: 0.0000018, haircut: 0.01, fail: false }));

vi.mock("@/lib/db", () => ({ getDb: () => market.handle }));
vi.mock("@/lib/providers", () => {
  const values = new Map<string, string>();
  const redis = {
    get: async (key: string) => values.get(key) ?? null,
    set: async (key: string, value: string) => values.set(key, value),
    publish: async () => 0,
  };
  const ok = (data: unknown) => ({ ok: true, data, fromCache: false, source: "test", fetchedAt: "" });
  return {
    getRedis: () => redis,
    getProviders: () => ({
      helius: { getAsset: async () => ok({ decimals: 6 }) },
      dexscreener: { getTokens: async () => ok([{ priceUsd: String(SOL_USD) }]) },
      jupiter: {
        quoteSwap: async (q: { inputMint: string; amountRaw: string }) => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          if (market.fail) return { ok: false, reason: "timeout", source: "jupiter" };
          const amount = Number(q.amountRaw);
          const keep = 1 - market.haircut;
          const out = q.inputMint === SOL ? (amount / 1e9 / market.tokenPriceSol) * 1e6 * keep : (amount / 1e6) * market.tokenPriceSol * 1e9 * keep;
          return ok({ quoted: true, outAmountLamports: String(Math.round(out)), priceImpactPct: 0.5 });
        },
      },
    }),
  };
});

describe.skipIf(!url)("paper trades on Postgres", () => {
  let handle: DbHandle;
  let user: typeof schema.users.$inferSelect;

  const load = async () => {
    const [row] = await handle.db.select().from(schema.users).where(eq(schema.users.id, user.id));
    return row!;
  };
  const buy = async (sizeSol: number, stopPct = 20) => {
    const { paperBuy } = await import("./execute");
    return paperBuy(await load(), {}, {
      mint: MINT, sizeSol, stopPct, thesis: "a thesis for the test", sellReason: "a reason for the test", ladder: [{ multiple: 2, sellPct: 100 }],
    });
  };
  const sell = async (positionId: string, sellPct: number) => {
    const { paperSell } = await import("./execute");
    return paperSell(await load(), { positionId, sellPct });
  };
  const position = async (id: string) => {
    const { loadPosition } = await import("./portfolio");
    return (await loadPosition(user.id, id))!;
  };

  beforeAll(() => {
    handle = createDb(url!, { max: 10 });
    market.handle = handle;
  });
  afterAll(() => handle.close());

  beforeEach(async () => {
    Object.assign(market, { tokenPriceSol: 0.0000018, haircut: 0.01, fail: false });
    await handle.db.delete(schema.users);
    await handle.db.delete(schema.riskReports);
    await handle.db.delete(schema.tokens);
    await handle.db.insert(schema.tokens).values({ mint: MINT, symbol: "TEST", latestPrice: String(0.0000018 * SOL_USD), latestMarketCap: "900000" });
    await handle.db.insert(schema.riskReports).values({ mint: MINT, verdict: "PASS", score: 80, scoreBreakdown: { band: "MEDIUM" }, configVersion: "test", hardFilterResults: [] } as never);
    [user] = (await handle.db.insert(schema.users).values({ walletAddress: "test-wallet", paperBalanceSol: "50" }).returning()) as [typeof user];
  });

  it("pays out once when the same position is sold twice at the same moment", async () => {
    const bought = await buy(1);
    if (!bought.ok) throw new Error(bought.error);
    const results = await Promise.all([sell(bought.positionId, 100), sell(bought.positionId, 100), sell(bought.positionId, 50)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const sales = (await handle.db.select().from(schema.trades)).filter((t) => t.side === "sell");
    expect(sales).toHaveLength(1);
    expect(Number((await load()).paperBalanceSol)).toBeCloseTo(49 + Number(sales[0]!.solAmount), 8);
  });

  it("matches cash to the profit shown after selling in parts", async () => {
    const bought = await buy(1);
    if (!bought.ok) throw new Error(bought.error);
    market.tokenPriceSol = 0.0000019;
    await handle.db.update(schema.tokens).set({ latestPrice: String(0.0000019 * SOL_USD) });

    expect(await sell(bought.positionId, 25)).toMatchObject({ ok: true, closed: false });
    const partly = await position(bought.positionId);
    expect(partly.remainingTokens / partly.boughtTokens).toBeCloseTo(0.75, 6);
    expect(partly.remainingCostSol).toBeCloseTo(0.75, 6);
    expect(partly.realizedPnlSol).toBeGreaterThan(0);

    expect(await sell(bought.positionId, 50)).toMatchObject({ ok: true, closed: false });
    expect(await sell(bought.positionId, 100)).toMatchObject({ ok: true, closed: true });
    const closed = await position(bought.positionId);
    expect(closed.status).toBe("closed");
    expect(closed.remainingTokens).toBe(0);
    expect(Number((await load()).paperBalanceSol) - 50).toBeCloseTo(closed.realizedPnlSol!, 7);
    // Selling pays 1% under the market price here, and that is what the breakdown reports.
    expect(closed.sellingCostSol! / (closed.realizedPnlSol! + 1 + closed.sellingCostSol!)).toBeCloseTo(0.01, 4);
  });

  it("stores the price paid, averages it on a second buy and moves the stop", async () => {
    const first = await buy(1);
    if (!first.ok) throw new Error(first.error);
    const one = await position(first.positionId);
    expect(one.entryPriceUsd).toBeCloseTo((0.0000018 * SOL_USD) / 0.99, 9);
    expect(one.entryMarketPriceUsd).toBeCloseTo(0.0000018 * SOL_USD, 9);

    market.tokenPriceSol = 0.0000036;
    const second = await buy(1, 50);
    expect(second).toMatchObject({ ok: true, positionId: first.positionId });
    const both = await position(first.positionId);
    expect(both.entryPriceUsd).toBeCloseTo((both.remainingCostSol / both.remainingTokens) * SOL_USD, 8);
    expect(both.exitPlan.stopPriceUsd).toBeCloseTo(both.entryPriceUsd * 0.8, 8);
  });

  it("starts the cooldown from the whole trade, not the last part", async () => {
    const bought = await buy(1);
    if (!bought.ok) throw new Error(bought.error);
    market.tokenPriceSol = 0.0000036;
    await sell(bought.positionId, 90);
    market.tokenPriceSol = 0.0000009;
    await sell(bought.positionId, 100);
    expect((await position(bought.positionId)).realizedPnlSol).toBeGreaterThan(0);
    expect((await load()).settings).toMatchObject({ dailyLoss: expect.anything() });
    expect((await load()).settings).not.toMatchObject({ lastLosingTradeAt: expect.any(String) });
  });

  it("changes nothing when the price service fails", async () => {
    const bought = await buy(1);
    if (!bought.ok) throw new Error(bought.error);
    market.fail = true;
    expect(await buy(0.5)).toMatchObject({ ok: false, status: 503 });
    expect(await sell(bought.positionId, 100)).toMatchObject({ ok: false, status: 503 });
    expect(Number((await load()).paperBalanceSol)).toBe(49);
    expect((await position(bought.positionId)).status).toBe("open");
  });
});
