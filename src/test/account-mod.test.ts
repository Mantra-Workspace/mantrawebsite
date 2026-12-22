import { describe, expect, it } from "vitest";
import {
  ACCOUNT_MOD_KEY,
  activeSuspension,
  applyAction,
  readModeration,
} from "@/lib/mantra/account-mod";

const NOW = Date.parse("2026-01-10T12:00:00Z");
const none = readModeration(null);

describe("account moderation", () => {
  it("treats missing or broken records as clean", () => {
    for (const bad of [undefined, null, "x", {}, { [ACCOUNT_MOD_KEY]: 5 }])
      expect(activeSuspension(readModeration(bad))).toBeNull();
  });

  it("ends a timed suspension on its own", () => {
    const m = applyAction(none, { kind: "suspend", reason: "Spam", by: "a", days: 7 }, NOW);
    expect(activeSuspension(m, NOW + 6 * 86400000)?.reason).toBe("Spam");
    expect(activeSuspension(m, NOW + 7 * 86400000)).toBeNull();
  });

  it("keeps an open-ended suspension until it is lifted", () => {
    const m = applyAction(none, { kind: "suspend", reason: "Scam", by: "a", days: null }, NOW);
    expect(activeSuspension(m, NOW + 3650 * 86400000)).not.toBeNull();
    const lifted = applyAction(m, { kind: "restore", reason: "Appeal", by: "b" }, NOW + 1);
    expect(activeSuspension(lifted, NOW + 2)).toBeNull();
    expect(lifted.log.map((e) => e.kind)).toEqual(["restore", "suspend"]);
  });

  it("warns without lifting a suspension, and keeps the log short", () => {
    let m = applyAction(none, { kind: "suspend", reason: "x", by: "a", days: 7 }, NOW);
    for (let i = 0; i < 20; i++) m = applyAction(m, { kind: "warn", reason: "w", by: "a" }, NOW);
    expect(activeSuspension(m, NOW)).not.toBeNull();
    expect(m.log).toHaveLength(10);
  });

  it("survives a round trip through the login record", () => {
    const m = applyAction(none, { kind: "suspend", reason: "x", by: "a", days: 1 }, NOW);
    expect(readModeration(JSON.parse(JSON.stringify({ [ACCOUNT_MOD_KEY]: m })))).toEqual(m);
  });
});
