import { describe, expect, it } from "vitest";
import {
  canSetRank,
  RANK_KEYS,
  rankFromRow,
  ranksToGive,
  SITE_RANKS,
  siteCan,
} from "@/lib/mantra/site-ranks";
import { requireSiteCan, siteRoleOf } from "@/lib/mantra/access.server";

/** A database with one person in it. */
const db = (row: object | null, admin = false) => ({
  from: (table: string) => {
    const q = {
      select: () => q,
      eq: () => q,
      maybeSingle: async () => ({
        data: table === "platform_admins" ? (admin ? { user_id: "x" } : null) : row,
      }),
    };
    return q;
  },
});

describe("Mantra team ranks", () => {
  it("adds something with every step up, and never full admin", () => {
    for (const role of ["staff", "moderator"] as const) {
      const steps = SITE_RANKS.filter((r) => r.role === role);
      expect(steps).toHaveLength(4);
      steps.slice(1).forEach((r, i) => {
        expect(r.can).toEqual(expect.arrayContaining(steps[i]!.can));
        expect(r.can.length).toBeGreaterThan(steps[i]!.can.length);
      });
      for (const r of steps) expect(r.can).not.toContain("admin");
    }
  });

  it("keeps people from before ranks existed where they were", () => {
    expect(rankFromRow({ role: "staff" })).toBe("staff");
    expect(rankFromRow({ role: "moderator", rank: null })).toBe("moderator");
    // A leftover rank from the other team doesn't count, and neither does nonsense.
    expect(rankFromRow({ role: "staff", rank: "moderation_lead" })).toBe("staff");
    expect(rankFromRow({ role: "staff", rank: "admin" })).toBe("staff");
    expect(rankFromRow({ role: "owner", rank: "admin" })).toBeNull();
    expect(rankFromRow(null)).toBeNull();
  });

  it("lets leads manage only the ranks below them on their own team", () => {
    expect(canSetRank("staffing_lead", null, "senior_staff")).toBe(true);
    expect(canSetRank("staffing_lead", "staff", null)).toBe(true);
    for (const to of ["staffing_lead", "junior_moderator", "admin"] as const)
      expect(canSetRank("staffing_lead", null, to)).toBe(false);
    for (const from of ["staffing_lead", "moderator", "admin"] as const)
      expect(canSetRank("staffing_lead", from, null)).toBe(false);
    expect(canSetRank("moderation_lead", "moderator", "senior_moderator")).toBe(true);
    expect(canSetRank("moderation_lead", "staff", "moderator")).toBe(false);
    for (const by of [null, "staff", "senior_staff", "moderator", "senior_moderator"] as const)
      for (const to of [null, ...RANK_KEYS]) expect(canSetRank(by, null, to)).toBe(false);
    expect(ranksToGive("admin")).toEqual(RANK_KEYS);
  });

  it("is enforced on the server", async () => {
    const junior = db({ role: "moderator", rank: "junior_moderator" });
    await expect(requireSiteCan(junior, "x", "look")).resolves.toBeUndefined();
    await expect(requireSiteCan(junior, "x", "decide")).rejects.toThrow();
    await expect(
      requireSiteCan(db({ role: "staff", rank: "junior_staff" }), "x", "solve"),
    ).rejects.toThrow();
    await expect(requireSiteCan(db(null), "x", "tickets")).rejects.toThrow();
    await expect(requireSiteCan(db(null, true), "x", "admin")).resolves.toBeUndefined();
    expect(await siteRoleOf(junior, "x")).toBe("moderator");
    expect(siteCan(null, "tickets")).toBe(false);
  });
});
