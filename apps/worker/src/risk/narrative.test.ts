import { describe, expect, it } from "vitest";
import { narrativeWindowStart, normalizeNarrativeLabel } from "./narrative";

describe("normalizeNarrativeLabel", () => {
  it("folds case and extra spaces", () => {
    expect(normalizeNarrativeLabel("  Pepe   Coin ")).toBe("pepe coin");
  });
  it("drops a label too short to mean anything", () => {
    expect(normalizeNarrativeLabel("A")).toBeNull();
    expect(normalizeNarrativeLabel("  ")).toBeNull();
    expect(normalizeNarrativeLabel(null)).toBeNull();
  });
  it("keeps a two-character ticker", () => {
    expect(normalizeNarrativeLabel("AI")).toBe("ai");
  });
});

describe("narrativeWindowStart", () => {
  it("sends the window start as an ISO timestamp", () => {
    expect(narrativeWindowStart(new Date("2026-10-17T13:56:51.000Z"))).toBe("2026-10-17T13:56:51.000Z");
  });
});
