import { describe, expect, it } from "vitest";
import { pushMessage, pushStatusExpired } from "@meme-guard/shared-types";

describe("web push", () => {
  it("treats 404 and 410 as an expired subscription", () => {
    expect(pushStatusExpired(404)).toBe(true);
    expect(pushStatusExpired(410)).toBe(true);
    expect(pushStatusExpired(500)).toBe(false);
  });

  it("points a mint payload at the coin page", () => {
    const body = JSON.parse(pushMessage({ title: "PASS", body: "Score 80", mint: "Mint111" })) as {
      title: string;
      url: string;
    };
    expect(body.title).toBe("PASS");
    expect(body.url).toBe("/explore/Mint111");
  });
});
