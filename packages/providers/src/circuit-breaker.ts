import type { KeyValueStore, ProviderLogger, ProviderName } from "./types";

export interface CircuitBreaker {
  /** Returns false when the circuit is open (caller should fail closed as rate_limited/unavailable). */
  allow(provider: ProviderName): Promise<boolean>;
  /** Record a hard upstream failure (5xx / timeout / 429 after retries). */
  recordFailure(provider: ProviderName): Promise<void>;
  /** Record a successful upstream response. */
  recordSuccess(provider: ProviderName): Promise<void>;
}

const FAIL_KEY = (p: string) => `circuit:${p}:fails`;
const OPEN_KEY = (p: string) => `circuit:${p}:open_until`;

/**
 * Simple Redis-backed circuit breaker: trip after `failureThreshold` failures
 * inside the window, stay open for `openMs`, then allow a probe.
 */
export function createCircuitBreaker(
  store: KeyValueStore,
  log: ProviderLogger,
  opts: { failureThreshold?: number; windowMs?: number; openMs?: number; now?: () => number } = {},
): CircuitBreaker {
  const failureThreshold = opts.failureThreshold ?? 8;
  const windowMs = opts.windowMs ?? 60_000;
  const openMs = opts.openMs ?? 30_000;
  const now = opts.now ?? Date.now;

  return {
    async allow(provider) {
      try {
        const untilRaw = await store.get(OPEN_KEY(provider));
        if (!untilRaw) return true;
        const until = Number(untilRaw);
        if (!Number.isFinite(until) || until <= now()) return true;
        log.warn({ provider, openForMs: until - now() }, "provider circuit open");
        return false;
      } catch (error) {
        log.warn({ provider, err: String(error) }, "circuit breaker store failed; allowing");
        return true;
      }
    },
    async recordFailure(provider) {
      try {
        const key = FAIL_KEY(provider);
        const count = await store.incr(key);
        if (count === 1) await store.pexpire(key, windowMs);
        if (count >= failureThreshold) {
          await store.set(OPEN_KEY(provider), String(now() + openMs), "PX", openMs);
          log.warn({ provider, count, openMs }, "provider circuit tripped");
        }
      } catch (error) {
        log.warn({ provider, err: String(error) }, "circuit breaker recordFailure failed");
      }
    },
    async recordSuccess(provider) {
      try {
        await store.set(FAIL_KEY(provider), "0", "PX", 1);
      } catch {
        // ignore
      }
    },
  };
}
