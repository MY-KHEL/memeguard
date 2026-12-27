import { describe, expect, it } from "vitest";
import { createHelius } from "./helius";
import { createJupiter } from "./jupiter";
import { createMemoryStore } from "./rate-limit";
import { jsonResponse, silentLog, testDeps } from "./test-utils";
import { createUsageCounter } from "./usage";

describe("usage counter", () => {
  it("adds calls and credits per provider and starts again each UTC day", async () => {
    let time = Date.parse("2026-12-27T23:59:00Z");
    const usage = createUsageCounter(createMemoryStore(() => time), silentLog, () => time);
    await usage.record("helius", 10);
    await usage.record("helius", 1);
    await usage.record("jupiter", 1);
    expect(await usage.today()).toEqual([
      { provider: "helius", calls: 2, credits: 11 },
      { provider: "jupiter", calls: 1, credits: 1 },
    ]);
    time += 60_000;
    expect(await usage.today()).toEqual([]);
  });

  it("counts real Helius calls at their price and cached answers as free", async () => {
    const body = { jsonrpc: "2.0", id: "1", result: { data: [], paginationToken: null } };
    const { deps } = testDeps([jsonResponse(body)], { HELIUS_API_KEY: "KEY" });
    const helius = createHelius(deps);
    await helius.getFirstTransaction("WALLET");
    await helius.getFirstTransaction("WALLET");
    expect(await createUsageCounter(deps.store, deps.log, deps.now).today()).toEqual([{ provider: "helius", calls: 1, credits: 10 }]);
  });

  it("returns null when the store is down", async () => {
    const broken = { ...createMemoryStore(), get: async () => { throw new Error("down"); } };
    expect(await createUsageCounter(broken, silentLog).today()).toBeNull();
  });
});

describe("background share of the Jupiter budget", () => {
  it("stops background calls first, so user quotes still go through", async () => {
    const quote = () => jsonResponse({ outAmount: "5", priceImpact: -0.1 });
    const { deps } = testDeps(Array.from({ length: 60 }, quote), { JUPITER_API_KEY: "KEY" });
    const worker = createJupiter({ ...deps, background: true });
    const web = createJupiter(deps);
    const ask = (jupiter: typeof web, n: number) => jupiter.quoteSwap({ inputMint: "A", outputMint: "B", amountRaw: String(n) });
    for (let i = 0; i < 40; i++) expect((await ask(worker, i)).ok).toBe(true);
    // Refused background calls must not use up the part kept for users.
    for (let i = 100; i < 130; i++) expect((await ask(worker, i)).ok).toBe(false);
    for (let i = 200; i < 220; i++) expect((await ask(web, i)).ok).toBe(true);
    expect((await ask(web, 300)).ok).toBe(false);
  });
});
