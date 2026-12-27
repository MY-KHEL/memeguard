import { describe, expect, it } from "vitest";
import { parseLiveAllowlist, walletAllowlisted } from "./live-access";

describe("live allowlist", () => {
  it("parses comma wallets and matches case-insensitively", () => {
    const list = parseLiveAllowlist(" Aaa,bbb , ");
    expect(list).toEqual(["Aaa", "bbb"]);
    expect(walletAllowlisted("aaa", list)).toBe(true);
    expect(walletAllowlisted("ccc", list)).toBe(false);
  });

  it("empty allowlist denies everyone", () => {
    expect(parseLiveAllowlist("")).toEqual([]);
    expect(parseLiveAllowlist(undefined)).toEqual([]);
    expect(walletAllowlisted("any", [])).toBe(false);
  });
});
