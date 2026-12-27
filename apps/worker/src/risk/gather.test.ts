import type { Database } from "@meme-guard/db";
import type { Providers, RugCheckReport } from "@meme-guard/providers";
import { describe, expect, it, vi } from "vitest";
import { devInputs, evaluateMint, sellAmountRaw } from "./gather";

describe("sellAmountRaw", () => {
  it("converts the config USD test size into token base units", () => {
    expect(sellAmountRaw({ testAmountUsd: 10, priceUsd: 0.01, decimals: 6 })).toBe("1000000000");
  });
  it("falls back to a tiny raw amount when price is unknown", () => {
    expect(sellAmountRaw({ testAmountUsd: 10, priceUsd: null, decimals: 6 })).toBe("10000");
  });
});

const found = <T>(data: T) => ({ ok: true as const, data, fetchedAt: "", fromCache: false, source: "helius" as const });
const down = { ok: false as const, reason: "unavailable" as const, source: "helius" as const, error: "down" };

describe("devInputs", () => {
  it("turns the amount bought into a share of supply", () => {
    const res = devInputs(found({ boughtUi: 30_000_000, sold: false, complete: true }), 1_000_000_000);
    expect(res.boughtPct).toEqual({ status: "ok", value: 3 });
    expect(res.sold).toEqual({ status: "ok", value: false });
  });

  it("keeps unknown data unavailable", () => {
    expect(devInputs(null, 1).sold.status).toBe("unavailable");
    expect(devInputs(down, 1).boughtPct.status).toBe("unavailable");
    expect(devInputs(found({ boughtUi: 1, sold: false, complete: true }), null).boughtPct.status).toBe("unavailable");
  });

  it("trusts a sale in an unfinished history, but not the absence of one", () => {
    expect(devInputs(found({ boughtUi: 1, sold: true, complete: false }), 100).sold).toEqual({ status: "ok", value: true });
    expect(devInputs(found({ boughtUi: 1, sold: false, complete: false }), 100).sold.status).toBe("unavailable");
  });
});

describe("evaluateMint", () => {
  // Every query resolves to no rows; only the provider calls matter here.
  const emptyDb = (): Database => {
    const chain: unknown = new Proxy(() => undefined, {
      get: (_t, key) => (key === "then" ? (resolve: (rows: unknown[]) => void) => resolve([]) : chain),
      apply: () => chain,
    });
    return chain as Database;
  };
  const report = (over: Partial<RugCheckReport>): RugCheckReport => ({
    mint: "MINT", mintAuthority: null, freezeAuthority: null, decimals: 6, creator: "CREATOR", creatorTokenCount: 1, rugged: false,
    lpLockedPct: 100, onBondingCurve: false, launchpad: null, liquidityUsd: 50_000, holders: 500,
    topHolders: [{ tokenAccount: "T", owner: "HOLDER", pct: 1, uiAmount: 1, isLp: false }],
    largestNonLpHolderPct: 1, top5Pct: 1, top10Pct: 1, clusters: [], bundledClusterSupplyPct: 0, rawRisks: [], ...over,
  });
  const setup = (rug: RugCheckReport) => {
    const getFirstTransaction = vi.fn(async () => down);
    const getCreatorTrades = vi.fn(async () => down);
    const providers = {
      rugcheck: { getReport: async () => found(rug) },
      helius: { isConfigured: () => true, getAsset: async () => down, getFirstTransaction, getCreatorTrades },
      marketData: { getCandles: async () => down },
      dexscreener: { getTokens: async () => down },
      jupiter: { simulateSell: async () => found({ quoted: true, priceImpactPct: 1 }) },
    } as unknown as Providers;
    return { providers, getFirstTransaction, getCreatorTrades };
  };

  it("skips the paid wallet and creator lookups once a cheap rule has failed", async () => {
    const s = setup(report({ mintAuthority: "AUTHORITY" }));
    const { evaluation } = await evaluateMint("MINT", { db: emptyDb(), providers: s.providers });
    expect(evaluation.verdict).toBe("BLOCKED");
    expect(s.getFirstTransaction).not.toHaveBeenCalled();
    expect(s.getCreatorTrades).not.toHaveBeenCalled();
    expect(evaluation.reasons.find((r) => r.rule === "fresh_wallets")).toMatchObject({ result: "unverified", detail: "not checked, already blocked" });
    expect(evaluation.unavailableSources).not.toContain("skipped");
  });

  it("does the lookups when nothing has failed, and a failed lookup stays unverified", async () => {
    const s = setup(report({}));
    const { evaluation } = await evaluateMint("MINT", { db: emptyDb(), providers: s.providers });
    expect(s.getFirstTransaction).toHaveBeenCalledWith("HOLDER");
    expect(s.getCreatorTrades).toHaveBeenCalledWith("CREATOR", "MINT");
    expect(evaluation.verdict).toBe("UNVERIFIED");
    expect(evaluation.reasons.find((r) => r.rule === "fresh_wallets")).toMatchObject({ result: "unverified", detail: "wallet ages unavailable" });
  });
});
