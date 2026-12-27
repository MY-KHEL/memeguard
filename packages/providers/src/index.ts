/**
 * One module per external API (docs/SPEC.md section 5).
 * Every provider returns ProviderResult, caches, rate limits, and never
 * throws on upstream failure.
 */
import { createBirdeye, type BirdeyeProvider } from "./birdeye";
import { createDexScreener, type DexScreenerProvider } from "./dexscreener";
import { createGeckoTerminal, type GeckoTerminalProvider } from "./geckoterminal";
import { createUsageCounter, type UsageCounter } from "./usage";
import { createHelius, type HeliusProvider } from "./helius";
import { createCoinGecko, type CoinGeckoProvider } from "./coingecko";
import { createJupiter, type JupiterProvider } from "./jupiter";
import { createMarketData, type MarketDataFacade } from "./market-data";
import { createMindshare, type MindshareProvider } from "./mindshare";
import { createRugCheck, type RugCheckProvider } from "./rugcheck";
import { createXMentions, type XMentionsProvider } from "./x-mentions";
import type { ProviderDeps } from "./types";

export * from "./types";
export * from "./candles";
export { fetchJson } from "./http";
export { createCache, cacheKey, type ProviderCache } from "./cache";
export { createRateLimiter, createMemoryStore, type RateLimiter } from "./rate-limit";
export { createCircuitBreaker, type CircuitBreaker } from "./circuit-breaker";
export { createProviderClient, type ProviderClient, type ProviderClientConfig, type RequestOptions } from "./client";
export * from "./dexscreener";
export * from "./token-rows";
export * from "./geckoterminal";
export * from "./birdeye";
export * from "./helius";
export * from "./usage";
export * from "./rugcheck";
export * from "./jupiter";
export * from "./coingecko";
export * from "./mindshare";
export * from "./x-mentions";
export * from "./market-data";

export interface Providers {
  dexscreener: DexScreenerProvider;
  geckoterminal: GeckoTerminalProvider;
  birdeye: BirdeyeProvider;
  helius: HeliusProvider;
  rugcheck: RugCheckProvider;
  jupiter: JupiterProvider;
  coingecko: CoinGeckoProvider;
  mindshare: MindshareProvider;
  xMentions: XMentionsProvider;
  marketData: MarketDataFacade;
  usage: UsageCounter;
  /** Which optional providers have credentials. Missing means UNVERIFIED downstream, never a pass. */
  configured: { birdeye: boolean; helius: boolean; jupiter: boolean };
}

export function createProviders(deps: ProviderDeps): Providers {
  const dexscreener = createDexScreener(deps);
  const geckoterminal = createGeckoTerminal(deps);
  const birdeye = createBirdeye(deps);
  const helius = createHelius(deps);
  const rugcheck = createRugCheck(deps);
  const jupiter = createJupiter(deps);
  const coingecko = createCoinGecko(deps);
  const mindshare = createMindshare(deps);
  const xMentions = createXMentions(deps);
  const marketData = createMarketData({ birdeye, geckoterminal, helius, now: deps.now });
  return {
    dexscreener,
    geckoterminal,
    birdeye,
    helius,
    rugcheck,
    jupiter,
    coingecko,
    mindshare,
    xMentions,
    marketData,
    usage: createUsageCounter(deps.store, deps.log, deps.now),
    configured: { birdeye: birdeye.isConfigured(), helius: helius.isConfigured(), jupiter: jupiter.isConfigured() },
  };
}
