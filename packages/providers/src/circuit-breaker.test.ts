import { describe, expect, it } from "vitest";
import { createCircuitBreaker } from "./circuit-breaker";
import { createMemoryStore } from "./rate-limit";

const log = { debug() {}, info() {}, warn() {}, error() {} };

describe("createCircuitBreaker", () => {
  it("trips after the failure threshold and blocks until openMs elapses", async () => {
    let now = 1_000_000;
    const store = createMemoryStore(() => now);
    const circuit = createCircuitBreaker(store, log, {
      failureThreshold: 3,
      windowMs: 60_000,
      openMs: 10_000,
      now: () => now,
    });

    expect(await circuit.allow("jupiter")).toBe(true);
    await circuit.recordFailure("jupiter");
    await circuit.recordFailure("jupiter");
    expect(await circuit.allow("jupiter")).toBe(true);
    await circuit.recordFailure("jupiter");
    expect(await circuit.allow("jupiter")).toBe(false);

    now += 11_000;
    expect(await circuit.allow("jupiter")).toBe(true);
  });
});
