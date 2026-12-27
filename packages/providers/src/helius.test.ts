import { describe, expect, it } from "vitest";
import { createHelius } from "./helius";
import { jsonResponse, testDeps } from "./test-utils";

const assetBody = {
  jsonrpc: "2.0",
  id: "meme-guard",
  result: {
    id: "MINT",
    content: { metadata: { name: "Test Coin", symbol: "TST" }, links: { image: "https://img" } },
    authorities: [{ address: "AUTH", scopes: ["full"] }],
    mutable: true,
    burnt: false,
    token_info: { supply: 1000000000000000, decimals: 6, token_program: "Tokenkeg", mint_authority: null, freeze_authority: "FRZ" },
  },
};

describe("helius", () => {
  it("reports not_configured without a key", async () => {
    const { deps, calls } = testDeps([]);
    const h = createHelius(deps);
    expect(h.isConfigured()).toBe(false);
    const res = await h.getAsset("MINT");
    expect(!res.ok && res.reason).toBe("not_configured");
    expect(calls.length).toBe(0);
  });

  it("posts JSON-RPC with the api key and maps asset fields", async () => {
    const { deps, calls } = testDeps([jsonResponse(assetBody)], { HELIUS_API_KEY: "KEY" });
    const res = await createHelius(deps).getAsset("MINT");
    expect(calls[0]?.url).toBe("https://mainnet.helius-rpc.com/?api-key=KEY");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({ method: "getAsset", params: { id: "MINT" } });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data).toMatchObject({
        mint: "MINT",
        symbol: "TST",
        decimals: 6,
        supplyRaw: "1000000000000000",
        supplyUi: 1_000_000_000,
        mintAuthority: null,
        freezeAuthority: "FRZ",
      });
    }
  });

  it("turns RPC error objects into failures", async () => {
    const { deps } = testDeps([jsonResponse({ jsonrpc: "2.0", id: "1", error: { code: -32029, message: "Rate limit exceeded" } })], {
      HELIUS_API_KEY: "KEY",
    });
    const res = await createHelius(deps).getAsset("MINT");
    expect(!res.ok && res.reason).toBe("rate_limited");
  });

  it("maps largest accounts", async () => {
    const body = {
      jsonrpc: "2.0",
      id: "1",
      result: { context: { slot: 1 }, value: [{ address: "TA1", amount: "500", decimals: 2, uiAmount: 5, uiAmountString: "5" }] },
    };
    const { deps } = testDeps([jsonResponse(body)], { HELIUS_API_KEY: "KEY" });
    const res = await createHelius(deps).getTokenLargestAccounts("MINT");
    expect(res.ok && res.data[0]).toEqual({ tokenAccount: "TA1", amountRaw: "500", uiAmount: 5, decimals: 2 });
  });

  const history = (data: unknown[], paginationToken: string | null = null) => jsonResponse({ jsonrpc: "2.0", id: "1", result: { data, paginationToken } });
  // Same shape as a real getTransactionsForAddress response with full details and jsonParsed encoding.
  const tx = (keys: string[], pre: number[], post: number[], tokens: { pre?: unknown[]; post?: unknown[] } = {}) => ({
    slot: 1,
    transactionIndex: 0,
    blockTime: 1_700_000_000,
    transaction: { signatures: ["SIG"], message: { accountKeys: keys.map((pubkey) => ({ pubkey, signer: false, writable: true, source: "transaction" })) } },
    meta: { err: null, preBalances: pre, postBalances: post, preTokenBalances: tokens.pre ?? [], postTokenBalances: tokens.post ?? [] },
  });
  const held = (owner: string, amount: string, mint = "MINT") => ({ accountIndex: 1, mint, owner, uiTokenAmount: { amount, decimals: 6 } });

  it("reads wallet age and funder from the oldest transaction", async () => {
    // A relayer pays the fee; the SOL itself comes from FUNDER.
    const { deps, calls } = testDeps([history([tx(["RELAYER", "FUNDER", "WALLET"], [100, 9000, 0], [95, 1000, 8000])])], { HELIUS_API_KEY: "KEY" });
    const res = await createHelius(deps).getFirstTransaction("WALLET");
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      method: "getTransactionsForAddress",
      params: ["WALLET", { transactionDetails: "full", sortOrder: "asc", limit: 1, encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }],
    });
    expect(res.ok && res.data).toEqual({ signature: "SIG", timestamp: 1_700_000_000, fundingSource: "FUNDER" });
  });

  it("falls back to the fee payer when the wallet received no SOL", async () => {
    const { deps } = testDeps([history([tx(["PAYER", "WALLET"], [100, 0], [90, 0])])], { HELIUS_API_KEY: "KEY" });
    const res = await createHelius(deps).getFirstTransaction("WALLET");
    expect(res.ok && res.data?.fundingSource).toBe("PAYER");
  });

  it("returns null for a wallet without history and fails when the lookup fails", async () => {
    const empty = await createHelius(testDeps([history([])], { HELIUS_API_KEY: "KEY" }).deps).getFirstTransaction("WALLET");
    expect(empty.ok && empty.data).toBeNull();
    const error = jsonResponse({ jsonrpc: "2.0", id: "1", error: { code: -32603, message: "internal" } });
    const failed = await createHelius(testDeps([error], { HELIUS_API_KEY: "KEY" }).deps).getFirstTransaction("WALLET");
    expect(failed.ok).toBe(false);
  });

  it("adds up what the creator bought and notices a sale", async () => {
    const buy = tx(["CREATOR"], [10], [5], { post: [held("CREATOR", "3000000"), held("POOL", "9000000"), held("CREATOR", "7000000", "OTHER")] });
    const sell = tx(["CREATOR"], [5], [9], { pre: [held("CREATOR", "3000000")], post: [held("CREATOR", "1000000")] });
    const { deps, calls } = testDeps([history([buy]), history([buy, sell])], { HELIUS_API_KEY: "KEY" });
    const helius = createHelius(deps);
    const bought = await helius.getCreatorTrades("CREATOR", "MINT");
    expect(bought.ok && bought.data).toEqual({ boughtUi: 3, sold: false, complete: true });
    expect(JSON.parse(String(calls[0]?.init?.body)).params[1].filters).toEqual({ status: "succeeded", tokenTransfer: { mint: "MINT" } });
    const sold = await helius.getCreatorTrades("CREATOR", "MINT2");
    expect(sold.ok && sold.data).toEqual({ boughtUi: 0, sold: false, complete: true });
  });

  it("reports a sale and an incomplete page", async () => {
    const sell = tx(["CREATOR"], [5], [9], { pre: [held("CREATOR", "3000000")], post: [held("CREATOR", "1000000")] });
    const { deps } = testDeps([history(Array.from({ length: 100 }, () => sell), "1:1")], { HELIUS_API_KEY: "KEY" });
    const res = await createHelius(deps).getCreatorTrades("CREATOR", "MINT");
    expect(res.ok && res.data).toEqual({ boughtUi: 0, sold: true, complete: false });
  });
});
