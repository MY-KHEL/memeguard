import { describe, expect, it } from "vitest";
import { createJupiter } from "./jupiter";
import { jsonResponse, testDeps } from "./test-utils";

describe("jupiter", () => {
  it("quotes a sell without a taker and maps price impact", async () => {
    const body = {
      outAmount: "12345",
      // V2 reports a loss as a negative percentage.
      priceImpact: -2.5,
      routePlan: [{ swapInfo: { label: "Raydium" } }],
    };
    const { deps, calls } = testDeps([jsonResponse(body)], { JUPITER_API_KEY: "k" });
    const res = await createJupiter(deps).simulateSell({ mint: "MINT", amountRaw: "1000000" });
    expect(res.ok && res.data).toMatchObject({ quoted: true, priceImpactPct: 2.5, outAmountLamports: "12345", routeLabels: ["Raydium"] });
    expect(calls[0]?.url).toContain("/swap/v2/order");
    expect(calls[0]?.url).toContain("inputMint=MINT");
    expect(calls[0]?.url).not.toContain("taker=");
    expect(calls[0]?.init?.headers).toMatchObject({ "x-api-key": "k" });
  });

  it.each([
    [{ priceImpact: -0.8193 }, 0.8193],
    [{ priceImpact: -42 }, 42],
    [{ priceImpact: 0.4 }, 0],
    [{ priceImpact: 0 }, 0],
    // Deprecated field: a 0-1 ratio. Either sign counts as a loss.
    [{ priceImpactPct: "-0.12" }, 12],
    [{ priceImpactPct: 0.02 }, 2],
    [{ priceImpactPct: "abc" }, null],
    [{ priceImpactPct: "" }, null],
    [{}, null],
  ])("reports price impact as percent lost: %j", async (fields, expected) => {
    const { deps } = testDeps([jsonResponse({ outAmount: "1", ...fields })]);
    const res = await createJupiter(deps).simulateSell({ mint: "MINT", amountRaw: "1" });
    expect(res.ok && res.data.priceImpactPct).toBe(expected);
  });

  it("sends the priority fee under the name Jupiter documents", async () => {
    const { deps, calls } = testDeps([jsonResponse({ outAmount: "1", transaction: "AQID", requestId: "r" })]);
    await createJupiter(deps).buildSwapOrder({ inputMint: "A", outputMint: "B", amountRaw: "1", taker: "W", priorityFeeLamports: 5000 });
    expect(calls[0]?.url).toContain("priorityFeeLamports=5000");
  });

  it("treats a missing outAmount as an unquoted sell, not an outage", async () => {
    const { deps } = testDeps([jsonResponse({ errorCode: "NO_ROUTES_FOUND", errorMessage: "no route" })]);
    const res = await createJupiter(deps).simulateSell({ mint: "MINT", amountRaw: "1" });
    expect(res.ok && res.data).toMatchObject({ quoted: false, reason: "error", code: "NO_ROUTES_FOUND" });
  });

  it("quotes a buy from SOL to mint without a taker", async () => {
    const body = { outAmount: "900", priceImpact: -1.1, inAmount: "1000000000" };
    const { deps, calls } = testDeps([jsonResponse(body)], { JUPITER_API_KEY: "k" });
    const res = await createJupiter(deps).quoteSwap({
      inputMint: "So11111111111111111111111111111111111111112",
      outputMint: "MINT",
      amountRaw: "1000000000",
    });
    expect(res.ok && res.data).toMatchObject({ quoted: true, outAmountLamports: "900", priceImpactPct: 1.1 });
    expect(calls[0]?.url).toContain("inputMint=So11111111111111111111111111111111111111112");
    expect(calls[0]?.url).toContain("outputMint=MINT");
    expect(calls[0]?.url).not.toContain("taker=");
  });

  it("builds an unsigned swap for the taker and does not cache it", async () => {
    const body = { outAmount: "900", inAmount: "1000000000", priceImpact: -1.2, transaction: "AQID", requestId: "req-1" };
    const { deps, calls } = testDeps([jsonResponse(body)], { JUPITER_API_KEY: "k" });
    const taker = "Wallet1111111111111111111111111111111111";
    const res = await createJupiter(deps).buildSwapOrder({
      inputMint: "So11111111111111111111111111111111111111112",
      outputMint: "MINT",
      amountRaw: "1000000000",
      taker,
    });
    expect(res.ok && res.data).toMatchObject({ quoted: true, transaction: "AQID", requestId: "req-1", priceImpactPct: 1.2 });
    expect(calls[0]?.url).toContain(`taker=${taker}`);
    expect(calls[0]?.url).not.toMatch(/private|seed|secret/i);
    expect(res.ok && res.fromCache).toBe(false);
  });

  it("does not return a transaction when Jupiter cannot assemble one", async () => {
    const body = { outAmount: "900", transaction: "", errorCode: 3, errorMessage: "could not build" };
    const { deps } = testDeps([jsonResponse(body)]);
    const res = await createJupiter(deps).buildSwapOrder({
      inputMint: "So11111111111111111111111111111111111111112",
      outputMint: "MINT",
      amountRaw: "1",
      taker: "Wallet1111111111111111111111111111111111",
    });
    expect(res.ok && res.data).toMatchObject({ quoted: false, transaction: null, requestId: null, reason: "error" });
  });

  it("passes through upstream failures as ProviderResult", async () => {
    const { deps } = testDeps([jsonResponse({ error: "no" }, 500)]);
    const res = await createJupiter(deps).simulateSell({ mint: "MINT", amountRaw: "1" });
    expect(!res.ok && res.reason).toBe("unavailable");
  });

  it("posts a signed swap to /execute and maps a confirmed landing", async () => {
    const body = {
      status: "Success",
      signature: "Sig111",
      code: 0,
      totalInputAmount: "100000000",
      totalOutputAmount: "5000000",
    };
    const { deps, calls } = testDeps([jsonResponse(body)], { JUPITER_API_KEY: "k" });
    const res = await createJupiter(deps).executeSwap({ signedTransaction: "AQID", requestId: "req-1" });
    expect(res.ok && res.data).toMatchObject({
      status: "Success",
      signature: "Sig111",
      code: 0,
      totalInputAmount: "100000000",
      totalOutputAmount: "5000000",
    });
    expect(calls[0]?.url).toContain("/swap/v2/execute");
    expect(calls[0]?.init?.method).toBe("POST");
    const posted = JSON.parse(String(calls[0]?.init?.body ?? "{}")) as { signedTransaction?: string; requestId?: string };
    expect(posted).toEqual({ signedTransaction: "AQID", requestId: "req-1" });
  });

  it("maps a Failed /execute landing without inventing success", async () => {
    const body = { status: "Failed", signature: "SigFail", code: -2, error: "slippage" };
    const { deps } = testDeps([jsonResponse(body)], { JUPITER_API_KEY: "k" });
    const res = await createJupiter(deps).executeSwap({ signedTransaction: "AQID", requestId: "req-1" });
    expect(res.ok && res.data).toMatchObject({ status: "Failed", signature: "SigFail", code: -2, error: "slippage" });
  });
});
