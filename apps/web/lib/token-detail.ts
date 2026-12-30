import { tokenDetailSchema, type TokenDetail } from "@meme-guard/shared-types";
import { getDb } from "./db";
import { getProviders } from "./providers";
import { getRecentSnapshots, getTokenRow, rowToListItem } from "./tokens-query";

/** What the database knows about a coin. No outside call, so this is fast. */
export async function loadStoredToken(mint: string) {
  const { db } = getDb();
  const [row, snapshots] = await Promise.all([getTokenRow(db, mint), getRecentSnapshots(db, mint)]);
  return row ? { ...rowToListItem(row), snapshots } : null;
}

/** Supply and authorities from Helius. Null when it is not configured or did not answer. */
export async function loadOnChain(mint: string) {
  const asset = await getProviders().helius.getAsset(mint);
  return asset.ok ? asset.data : null;
}

/**
 * Token detail = tracked database row + on-demand Helius metadata (supply,
 * authorities). Helius being down or unconfigured is reported in `sources`,
 * never hidden, and the rest of the detail still returns.
 * Used by the JSON route. The page streams the two halves separately.
 */
export async function loadTokenDetail(mint: string): Promise<TokenDetail | null> {
  const base = await loadStoredToken(mint);
  if (!base) return null;
  const asset = await loadOnChain(mint);
  return tokenDetailSchema.parse({
    ...base,
    symbol: base.symbol ?? (asset ? asset.symbol : null),
    name: base.name ?? (asset ? asset.name : null),
    imageUrl: base.imageUrl ?? (asset ? asset.imageUrl : null),
    creatorWallet: null,
    supplyUi: asset ? asset.supplyUi : null,
    decimals: asset ? asset.decimals : null,
    mintAuthority: asset ? asset.mintAuthority : null,
    freezeAuthority: asset ? asset.freezeAuthority : null,
    quoteSymbol: null,
    sources: { metadata: asset ? "helius" : base.symbol ? "dexscreener" : "none" },
  } satisfies TokenDetail);
}
