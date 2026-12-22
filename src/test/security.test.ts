import { describe, expect, it } from "vitest";
import { forBrowser } from "@/lib/mantra/api.functions";
import { safeUsername } from "@/lib/mantra/moderation.functions";
import { lockMinutes } from "@/lib/mantra/pin.server";
import { underLimit } from "@/lib/mantra/rate-limit.server";
import { isPushEndpoint, isWebLink, safePath } from "@/lib/mantra/safe-url";

describe("addresses", () => {
  it("only sends people to pages on this site", () => {
    expect(safePath("/w/1?tab=a#b")).toBe("/w/1?tab=a#b");
    for (const bad of [
      "//evil.test",
      "/\\evil.test",
      "/\t/evil.test",
      "https://evil.test",
      "javascript:alert(1)",
      "",
      null,
    ])
      expect(safePath(bad)).toBeUndefined();
  });

  it("only takes https links", () => {
    expect(isWebLink("https://a.test/x")).toBe(true);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", " https://a.test", "http://a"])
      expect(isWebLink(bad)).toBe(false);
  });

  it("only sends notifications to real push services", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(isPushEndpoint("https://web.push.apple.com/x")).toBe(true);
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://169.254.169.254/latest",
      "https://localhost/x",
      "https://evilgoogleapis.com/x",
      "https://fcm.googleapis.com.evil.test/x",
      "https://fcm.googleapis.com:8080/x",
      "https://fcm.googleapis.com@evil.test/x",
    ])
      expect(isPushEndpoint(bad)).toBe(false);
  });
});

describe("what the browser gets", () => {
  const row = {
    name: "Cafe",
    roblox_api_key_cipher: "c",
    roblox_verify_code: "v",
    game_key_hash: "h",
    link_code: "l",
    invite_code: "i",
    department_code: "d",
  };
  it("never includes keys", () => {
    for (const admin of [true, false]) {
      const out = forBrowser(row, admin);
      expect(out).not.toHaveProperty("roblox_api_key_cipher");
      expect(out).not.toHaveProperty("roblox_verify_code");
      expect(out.game_key_hash).toBe("set");
    }
  });
  it("shows codes to admins only", () => {
    expect(forBrowser(row, true)).toMatchObject({ link_code: "l", invite_code: "i" });
    expect(forBrowser(row, false)).toMatchObject({
      name: "Cafe",
      link_code: null,
      invite_code: null,
      department_code: null,
    });
  });
});

describe("guessing and spam", () => {
  it("locks a PIN for longer each time", () => {
    expect([0, 1, 4, 5, 6, 10, 15, 20, 50].map(lockMinutes)).toEqual([
      0, 0, 0, 15, 0, 60, 240, 1440, 1440,
    ]);
  });
  it("stops at the limit, then starts over", () => {
    const go = (now: number) => underLimit("test", 2, 1000, now);
    expect([go(0), go(1), go(2), go(1001)]).toEqual([true, true, false, true]);
  });
  it("keeps second commands out of names", () => {
    expect(safeUsername("Deer_01")).toBe("Deer_01");
    for (const bad of ["a b", "me;:ban all", "me\n:ban", "", null])
      expect(safeUsername(bad)).toBe(null);
  });
});
