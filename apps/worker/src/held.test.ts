import { describe, expect, it } from "vitest";
import { rotate } from "./held";

describe("rotate", () => {
  it("returns everything when it fits", () => {
    expect(rotate(["a", "b"], 5, 2)).toEqual({ batch: ["a", "b"], next: 0 });
    expect(rotate([], 0, 2)).toEqual({ batch: [], next: 0 });
  });

  it("reaches every item in turn and wraps around", () => {
    const items = ["a", "b", "c", "d", "e"];
    const first = rotate(items, 0, 2);
    const second = rotate(items, first.next, 2);
    const third = rotate(items, second.next, 2);
    expect([first.batch, second.batch, third.batch]).toEqual([["a", "b"], ["c", "d"], ["e", "a"]]);
    expect(third.next).toBe(1);
  });
});
