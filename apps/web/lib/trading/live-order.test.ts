import { describe, expect, it, vi } from "vitest";
import { succeed, type JupiterSwapOrder } from "@meme-guard/providers";
import { prepareLiveOrder } from "./live-order";

const wallet = "Wallet1111111111111111111111111111111111";

function order(over: Partial<JupiterSwapOrder> = {}): JupiterSwapOrder {
  return {
    quoted: true,
    priceImpactPct: 1,
    outAmountLamports: "900",
    inAmountLamports: "1000000000",
    routeLabels: ["Raydium"],
    inputMint: "So11111111111111111111111111111111111111112",
    outputMint: "MINT",
    transaction: "AQID",
    requestId: "req-1",
    ...over,
  };
}

describe("prepareLiveOrder", () => {
  it("does not build a swap while live trading is off", async () => {
    const build = vi.fn();
    const res = await prepareLiveOrder({ enabled: false, tradable: true, wallet, build });
    expect(res).toEqual({ ok: false, status: 403, error: "live trading is off" });
    expect(build).not.toHaveBeenCalled();
  });

  it("refuses a coin that is not tradable", async () => {
    const build = vi.fn();
    const res = await prepareLiveOrder({ enabled: true, tradable: false, wallet, build });
    expect(res).toEqual({ ok: false, status: 403, error: "not tradable" });
    expect(build).not.toHaveBeenCalled();
  });

  it("returns the unsigned transaction for the signed-in wallet", async () => {
    const build = vi.fn(async () => succeed("jupiter", order(), false));
    const res = await prepareLiveOrder({ enabled: true, tradable: true, wallet, build });
    expect(build).toHaveBeenCalledWith(wallet);
    expect(res.ok && res.order.transaction).toBe("AQID");
    expect(res.ok && res.order.requestId).toBe("req-1");
  });

  it("keeps a missing or high-impact transaction from being signed", async () => {
    const missing = vi.fn(async () => succeed("jupiter", order({ quoted: false, transaction: null, requestId: null }), false));
    const empty = await prepareLiveOrder({ enabled: true, tradable: true, wallet, build: missing });
    expect(empty).toMatchObject({ ok: false, error: "no swap transaction" });

    const hot = vi.fn(async () => succeed("jupiter", order({ priceImpactPct: 50 }), false));
    const blocked = await prepareLiveOrder({ enabled: true, tradable: true, wallet, build: hot, maxPriceImpactPct: 10 });
    expect(blocked).toMatchObject({ ok: false, error: "price impact too high" });
    if (!blocked.ok) expect("transaction" in blocked).toBe(false);
  });

  it("refuses a buy when the price impact is unknown", async () => {
    const build = vi.fn(async () => succeed("jupiter", order({ priceImpactPct: null }), false));
    const res = await prepareLiveOrder({ enabled: true, tradable: true, wallet, build });
    expect(res).toMatchObject({ ok: false, error: "price impact unknown" });
  });

  it("never blocks a sell because of price impact", async () => {
    for (const priceImpactPct of [50, null]) {
      const build = vi.fn(async () => succeed("jupiter", order({ priceImpactPct }), false));
      const res = await prepareLiveOrder({ enabled: true, tradable: true, wallet, build, side: "sell" });
      expect(res.ok && res.order.priceImpactPct).toBe(priceImpactPct);
    }
  });
});
