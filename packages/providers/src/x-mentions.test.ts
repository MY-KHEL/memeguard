import { describe, expect, it, vi } from "vitest";
import { createMemoryStore } from "./rate-limit";
import { createXMentions } from "./x-mentions";
import type { ProviderDeps } from "./types";

const silent = { debug() {}, info() {}, warn() {}, error() {} };

function deps(env: ProviderDeps["env"] = {}, fetchImpl?: typeof fetch): ProviderDeps {
  return { store: createMemoryStore(), log: silent, env, fetchImpl };
}

describe("x mentions provider", () => {
  it("returns fixtures without a bearer token", async () => {
    const provider = createXMentions(deps());
    expect(provider.mode()).toBe("fixture");
    const result = await provider.searchTokenMentions({
      mint: "So11111111111111111111111111111111111111112",
      sinceIso: new Date(0).toISOString(),
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data[0]?.matchMethod).toBe("fixture");
  });

  it("maps recent search hits with CA match when bearer is set", async () => {
    const mint = "Mint111111111111111111111111111111111111111";
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: [
            {
              id: "1",
              text: `check ${mint}`,
              author_id: "u1",
              created_at: "2026-11-10T00:00:00.000Z",
              public_metrics: { like_count: 3, reply_count: 1, retweet_count: 2 },
            },
          ],
          includes: { users: [{ id: "u1", username: "alpha" }] },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    ) as unknown as typeof fetch;
    const provider = createXMentions(deps({ X_BEARER_TOKEN: "bearer" }, fetchImpl));
    expect(provider.mode()).toBe("live");
    const result = await provider.searchTokenMentions({ mint, sinceIso: "2026-11-01T00:00:00.000Z" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toHaveLength(1);
      expect(result.data[0]?.handle).toBe("alpha");
      expect(result.data[0]?.matchMethod).toBe("contract");
    }
  });
});
