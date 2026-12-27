import type { JupiterSwapOrder, ProviderResult } from "@meme-guard/providers";
import { priceImpactRefusal, tradingConfig } from "@meme-guard/trading";

export interface LiveOrder {
  transaction: string;
  requestId: string;
  inputMint: string;
  outputMint: string;
  inAmountLamports: string | null;
  outAmountLamports: string | null;
  priceImpactPct: number | null;
  slippageBps: number;
}

export type LiveOrderResult =
  | { ok: true; order: LiveOrder }
  | { ok: false; status: 403 | 422; error: string };

/**
 * Builds an unsigned Jupiter swap for the signed-in wallet.
 * The flag stays off until LIVE_TRADING is set. This function never signs.
 */
export async function prepareLiveOrder(opts: {
  enabled: boolean;
  tradable: boolean;
  wallet: string;
  /** Sells are never refused for price impact; the user sees the number instead. */
  side?: "buy" | "sell";
  maxPriceImpactPct?: number;
  build: (taker: string) => Promise<ProviderResult<JupiterSwapOrder>>;
}): Promise<LiveOrderResult> {
  if (!opts.enabled) return { ok: false, status: 403, error: "live trading is off" };
  if (!opts.tradable) return { ok: false, status: 403, error: "not tradable" };
  const res = await opts.build(opts.wallet);
  if (!res.ok) return { ok: false, status: 422, error: res.error ?? "jupiter unavailable" };
  const order = res.data;
  if (!order.quoted || !order.transaction || !order.requestId) return { ok: false, status: 422, error: "no swap transaction" };
  if (opts.side !== "sell") {
    const refusal = priceImpactRefusal(order.priceImpactPct, opts.maxPriceImpactPct ?? tradingConfig.quote.max_price_impact_pct);
    if (refusal) return { ok: false, status: 422, error: refusal };
  }
  return {
    ok: true,
    order: {
      transaction: order.transaction,
      requestId: order.requestId,
      inputMint: order.inputMint,
      outputMint: order.outputMint,
      inAmountLamports: order.inAmountLamports,
      outAmountLamports: order.outAmountLamports,
      priceImpactPct: order.priceImpactPct,
      slippageBps: tradingConfig.quote.slippage_bps,
    },
  };
}
