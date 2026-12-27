import { describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "./rate-limit";
import { createMindshare } from "./mindshare";
import type { ProviderDeps } from "./types";

const silent = { debug() {}, info() {}, warn() {}, error() {} };

function deps(env: ProviderDeps["env"] = {}, fetchImpl?: typeof fetch): ProviderDeps {
  return { store: createMemoryStore(), log: silent, env, fetchImpl };
}

describe("mindshare provider", () => {
  it("returns fixtures when no narrative API key is set", async () => {
    const provider = createMindshare(deps());
    expect(provider.mode()).toBe("fixture");
    const result = await provider.forMint("So11111111111111111111111111111111111111112");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data[0]?.matchMethod).toBe("fixture");
  });

  it("stays live_pending for Kaito-only until Cookie or Kaito docs are wired", async () => {
    const provider = createMindshare(deps({ KAITO_API_KEY: "pending" }));
    expect(provider.mode()).toBe("live_pending");
    const result = await provider.forMint("So11111111111111111111111111111111111111112");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe("not_configured");
  });

  it("maps Cookie contract responses when COOKIE_API_KEY is set", async () => {
    const mint = "Mint111111111111111111111111111111111111111";
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          ok: true,
          agentName: "Demo Agent",
          mindshare: 2.5,
          mindshareDeltaPercent7d: 10,
          contracts: [{ chain: "solana", contractAddress: mint }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ) as unknown as typeof fetch;
    const provider = createMindshare(deps({ COOKIE_API_KEY: "cookie-key" }, fetchImpl));
    expect(provider.mode()).toBe("live");
    const result = await provider.forMint(mint);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data[0]?.matchMethod).toBe("contract");
      expect(result.data[0]?.mindshareShare).toBeCloseTo(0.025, 5);
    }
  });
});
