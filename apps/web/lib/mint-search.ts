import { sql } from "drizzle-orm";
import { schema, type Database } from "@meme-guard/db";
import {
  buildRows,
  type DexPair,
  type ProviderResult,
  type SnapshotRow,
  type TokenUpsertRow,
} from "@meme-guard/providers";
import { looksLikeMint, type TokenListQuery, type TokenListResponse } from "@meme-guard/shared-types";
import { exploreListQuery, listTokens } from "./tokens-query";

export interface MintSearchDeps {
  list: (q: TokenListQuery) => Promise<TokenListResponse>;
  fetchPairs: (mint: string) => Promise<ProviderResult<DexPair[]>>;
  store: (token: TokenUpsertRow, snapshot: SnapshotRow | null) => Promise<void>;
}

/**
 * Explore search. Name and ticker stay inside stored coins. A full contract
 * that is missing is looked up once on DexScreener and stored when a Solana
 * pair exists. A failed or empty lookup does not insert a placeholder.
 */
export async function searchTokenList(deps: MintSearchDeps, q: TokenListQuery, now = new Date()): Promise<TokenListResponse> {
  const query = exploreListQuery(q);
  const page = await deps.list(query);
  const mint = query.q?.trim();
  if (!mint || !looksLikeMint(mint) || page.items.length > 0) return page;

  let res: ProviderResult<DexPair[]>;
  try {
    res = await deps.fetchPairs(mint);
  } catch {
    return page;
  }
  if (!res.ok) return page;
  const pairs = res.data.filter((pair) => pair.chainId === "solana" && pair.baseToken.address === mint);
  if (pairs.length === 0) return page;
  const built = buildRows(mint, pairs, now);
  if (!built.token.pairAddress) return page;
  await deps.store(built.token, built.snapshot);
  return deps.list(query);
}

/** Writes the same token and snapshot columns the scanner upserts. */
export async function upsertDiscoveredToken(db: Database, token: TokenUpsertRow, snapshot: SnapshotRow | null): Promise<void> {
  const t = schema.tokens;
  const keep = (col: { name: string }) => sql.raw(`coalesce(excluded.${col.name}, tokens.${col.name})`);
  await db
    .insert(t)
    .values(token)
    .onConflictDoUpdate({
      target: t.mint,
      set: {
        symbol: keep(t.symbol),
        name: keep(t.name),
        createdAt: keep(t.createdAt),
        launchpad: keep(t.launchpad),
        pairAddress: keep(t.pairAddress),
        dexId: keep(t.dexId),
        imageUrl: keep(t.imageUrl),
        latestPrice: keep(t.latestPrice),
        latestMarketCap: keep(t.latestMarketCap),
        latestLiquidityUsd: keep(t.latestLiquidityUsd),
        latestVolume24h: keep(t.latestVolume24h),
        latestPriceChange1h: keep(t.latestPriceChange1h),
        lastSnapshotAt: keep(t.lastSnapshotAt),
      },
    });
  if (snapshot) await db.insert(schema.tokenSnapshots).values(snapshot);
}

export async function searchTrackedTokens(
  db: Database,
  q: TokenListQuery,
  fetchPairs: (mint: string) => Promise<ProviderResult<DexPair[]>>,
): Promise<TokenListResponse> {
  return searchTokenList(
    {
      list: (query) => listTokens(db, query),
      fetchPairs,
      store: (token, snapshot) => upsertDiscoveredToken(db, token, snapshot),
    },
    q,
  );
}
