import { describe, expect, it, vi } from "vitest";
import { fail, succeed, type DexPair, type SnapshotRow, type TokenUpsertRow } from "@meme-guard/providers";
import type { TokenListItem, TokenListQuery, TokenListResponse } from "@meme-guard/shared-types";
import { searchTokenList } from "./mint-search";
import { exploreListQuery } from "./tokens-query";

const MINT = "11111111111111111111111111111111";

const baseQuery = {
  sort: "first_seen" as const,
  dir: "desc" as const,
  limit: 50,
};

function page(items: TokenListItem[]): TokenListResponse {
  return { items, nextCursor: null, total: items.length, generatedAt: "2026-10-30T00:00:00.000Z" };
}

function item(mint: string): TokenListItem {
  return {
    mint,
    symbol: "COIN",
    name: "Coin",
    imageUrl: null,
    launchpad: "pump.fun",
    dexId: "pumpfun",
    pairAddress: "PAIR1",
    priceUsd: 1,
    marketCapUsd: null,
    liquidityUsd: 10,
    volume24hUsd: null,
    priceChange1hPct: null,
    createdAt: null,
    firstSeenAt: "2026-10-30T00:00:00.000Z",
    lastSnapshotAt: null,
    verdict: "UNVERIFIED",
    riskScore: null,
  };
}

function pair(mint: string, chainId = "solana"): DexPair {
  return {
    chainId,
    dexId: "pumpfun",
    pairAddress: "PAIR1",
    baseToken: { address: mint, name: "Coin", symbol: "COIN" },
    quoteToken: { address: "So11111111111111111111111111111111111111112", symbol: "SOL" },
    priceUsd: "1",
    priceChange: null,
    liquidity: { usd: 10 },
  };
}

function harness(listResult: TokenListResponse | TokenListResponse[]) {
  const pages = Array.isArray(listResult) ? [...listResult] : [listResult];
  const seen: TokenListQuery[] = [];
  const list = vi.fn(async (q: TokenListQuery) => {
    seen.push(q);
    return pages.shift() ?? page([]);
  });
  const fetchPairs = vi.fn();
  const store = vi.fn<(token: TokenUpsertRow, snapshot: SnapshotRow | null) => Promise<undefined>>(async () => undefined);
  return { seen, list, fetchPairs, store };
}

describe("explore contract search", () => {
  it("returns a stored mint without calling DexScreener", async () => {
    const deps = harness(page([item(MINT)]));
    const res = await searchTokenList(deps, { ...baseQuery, q: MINT, minLiquidity: 1_000_000 });
    expect(res.items.map((row) => row.mint)).toEqual([MINT]);
    expect(deps.fetchPairs).not.toHaveBeenCalled();
    expect(deps.store).not.toHaveBeenCalled();
    expect(deps.seen[0]?.minLiquidity).toBeUndefined();
    expect(deps.seen[0]?.q).toBe(MINT);
  });

  it("stores an unknown mint when DexScreener has a Solana pair", async () => {
    const deps = harness([page([]), page([item(MINT)])]);
    deps.fetchPairs.mockResolvedValue(succeed("dexscreener", [pair(MINT)], false));
    const res = await searchTokenList(deps, { ...baseQuery, q: MINT });
    expect(res.items).toHaveLength(1);
    expect(deps.fetchPairs).toHaveBeenCalledWith(MINT);
    expect(deps.store).toHaveBeenCalledOnce();
    expect(deps.store.mock.calls[0]?.[0]).toMatchObject({ mint: MINT, pairAddress: "PAIR1", symbol: "COIN" });
  });

  it("leaves an unknown mint empty when DexScreener has no Solana pair", async () => {
    const deps = harness(page([]));
    deps.fetchPairs.mockResolvedValue(succeed("dexscreener", [pair(MINT, "ethereum")], false));
    const res = await searchTokenList(deps, { ...baseQuery, q: MINT });
    expect(res.items).toEqual([]);
    expect(deps.store).not.toHaveBeenCalled();

    deps.fetchPairs.mockResolvedValue(fail("dexscreener", "unavailable", "HTTP 500"));
    const failed = await searchTokenList(deps, { ...baseQuery, q: MINT });
    expect(failed.items).toEqual([]);
    expect(deps.store).not.toHaveBeenCalled();
  });

  it("keeps ticker search on stored coins and keeps list filters", async () => {
    const deps = harness(page([item(MINT)]));
    const res = await searchTokenList(deps, { ...baseQuery, q: "coin", minLiquidity: 100, verdict: "PASS" });
    expect(res.total).toBe(1);
    expect(deps.fetchPairs).not.toHaveBeenCalled();
    expect(deps.seen[0]?.minLiquidity).toBe(100);
    expect(deps.seen[0]?.verdict).toBe("PASS");
    expect(exploreListQuery({ ...baseQuery, q: "coin", maxAgeHours: 2 }).maxAgeHours).toBe(2);
  });
});
