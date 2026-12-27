import type { KeyValueStore, ProviderLogger, ProviderName } from "./types";

export interface ProviderUsage {
  provider: ProviderName;
  calls: number;
  /** Provider credits where the price per call is known, otherwise the same as calls. */
  credits: number;
}

export interface UsageCounter {
  record(provider: ProviderName, credits: number): Promise<void>;
  /** Usage since 00:00 UTC. Null when the store cannot be read. */
  today(): Promise<ProviderUsage[] | null>;
}

const KEEP_MS = 3 * 24 * 60 * 60 * 1000;
const PROVIDERS: ProviderName[] = [
  "dexscreener", "geckoterminal", "birdeye", "helius", "rugcheck", "jupiter", "coingecko", "mindshare", "x",
];

/**
 * Calls and credits per provider per UTC day, shared by the worker and the web app.
 * Cached answers are free and not counted. Retries inside one request count once.
 */
export function createUsageCounter(store: KeyValueStore, log: ProviderLogger, now: () => number = Date.now): UsageCounter {
  const key = (provider: ProviderName, kind: "calls" | "credits") =>
    `usage:${new Date(now()).toISOString().slice(0, 10)}:${provider}:${kind}`;

  async function add(name: string, amount: number) {
    const total = await store.incrby(name, amount);
    if (total === amount) await store.pexpire(name, KEEP_MS);
  }

  return {
    async record(provider, credits) {
      try {
        await Promise.all([add(key(provider, "calls"), 1), add(key(provider, "credits"), credits)]);
      } catch (error) {
        log.warn({ provider, err: String(error) }, "could not record provider usage");
      }
    },
    async today() {
      try {
        const rows = await Promise.all(
          PROVIDERS.map(async (provider) => {
            const [calls, credits] = await Promise.all([store.get(key(provider, "calls")), store.get(key(provider, "credits"))]);
            return { provider, calls: Number(calls ?? 0), credits: Number(credits ?? 0) };
          }),
        );
        return rows.filter((row) => row.calls > 0);
      } catch (error) {
        log.warn({ err: String(error) }, "could not read provider usage");
        return null;
      }
    },
  };
}
