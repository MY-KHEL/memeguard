import { describe, expect, it } from "vitest";
import { nextAfterMarketRefusal, nextCheckAt, orderQueue, type QueueRow } from "./queue";

const now = new Date("2026-12-27T12:00:00Z");
const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const row = (mint: string, over: Partial<QueueRow> = {}): QueueRow => ({
  mint, wanted: false, held: false, verdict: "BLOCKED", checkedAt: at(-60), nextCheckAt: at(-1), ...over,
});

describe("orderQueue", () => {
  it("puts wanted, held, PASS and new coins ahead of the rest", () => {
    const rows = [
      row("blocked"),
      row("new", { verdict: null, checkedAt: null, nextCheckAt: null }),
      row("pass", { verdict: "PASS" }),
      row("held", { held: true }),
      row("wanted", { wanted: true, nextCheckAt: at(300) }),
    ];
    expect(orderQueue(rows, now).map((r) => r.mint)).toEqual(["wanted", "held", "pass", "new", "blocked"]);
  });

  it("leaves out coins that are not due and takes the longest wait first", () => {
    const rows = [row("later", { nextCheckAt: at(1) }), row("b", { nextCheckAt: at(-1) }), row("a", { nextCheckAt: at(-9) }), row("exact", { nextCheckAt: now })];
    expect(orderQueue(rows, now).map((r) => r.mint)).toEqual(["a", "b", "exact"]);
  });
});

describe("nextAfterMarketRefusal", () => {
  it("looks again in five minutes but never moves a later date forward", () => {
    expect(nextAfterMarketRefusal({ nextCheckAt: null }, now)).toEqual(at(5));
    expect(nextAfterMarketRefusal({ nextCheckAt: at(-30) }, now)).toEqual(at(5));
    expect(nextAfterMarketRefusal({ nextCheckAt: at(120) }, now)).toEqual(at(120));
  });
});

describe("nextCheckAt", () => {
  const gap = (previous: Partial<QueueRow>, verdict: "PASS" | "BLOCKED" | "UNVERIFIED") =>
    (nextCheckAt(row("x", previous), verdict, now, 30).getTime() - now.getTime()) / 60_000;

  it("keeps PASS coins on the normal rhythm", () => {
    expect(gap({ verdict: "PASS", checkedAt: at(-120), nextCheckAt: at(0) }, "PASS")).toBe(30);
  });

  it("starts at 30 minutes for BLOCKED and 5 for UNVERIFIED, then doubles up to six hours", () => {
    expect(gap({ verdict: null, checkedAt: null, nextCheckAt: null }, "BLOCKED")).toBe(30);
    expect(gap({ verdict: "PASS" }, "UNVERIFIED")).toBe(5);
    expect(gap({ checkedAt: at(-30), nextCheckAt: at(0) }, "BLOCKED")).toBe(60);
    expect(gap({ verdict: "UNVERIFIED", checkedAt: at(-5), nextCheckAt: at(0) }, "UNVERIFIED")).toBe(10);
    expect(gap({ checkedAt: at(-300), nextCheckAt: at(0) }, "BLOCKED")).toBe(360);
  });

  it("never backs off a held coin", () => {
    expect(gap({ held: true, checkedAt: at(-300), nextCheckAt: at(0) }, "BLOCKED")).toBe(30);
  });
});
