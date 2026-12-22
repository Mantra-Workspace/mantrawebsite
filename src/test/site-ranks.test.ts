import { describe, expect, it } from "vitest";
import {
  canChangeRank,
  RANK_KEYS,
  ranksFromRow,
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
    expect(ranksFromRow({ role: "staff" })).toEqual(["staff"]);
    expect(ranksFromRow({ role: "moderator", ranks: [] })).toEqual(["moderator"]);
    expect(ranksFromRow({ role: "staff", rank: "senior_staff" })).toEqual(["senior_staff"]);
    // Leftover ranks above the saved role don't count, and neither does nonsense.
    expect(ranksFromRow({ role: "staff", ranks: ["moderation_lead"] })).toEqual(["staff"]);
    expect(ranksFromRow({ role: "staff", ranks: ["admin"] })).toEqual(["staff"]);
    expect(ranksFromRow({ role: "owner", ranks: ["admin"] })).toEqual([]);
    expect(ranksFromRow(null)).toEqual([]);
  });

  it("adds up what several ranks allow", () => {
    const both = ranksFromRow({ role: "moderator", ranks: ["junior_moderator", "senior_staff"] });
    expect(both).toEqual(["senior_staff", "junior_moderator"]);
    expect(siteCan(both, "inquiries")).toBe(true);
    expect(siteCan(both, "look")).toBe(true);
    expect(siteCan(both, "decide")).toBe(false);
  });

  it("lets leads manage only the ranks below them on the teams they lead", () => {
    expect(canChangeRank(["staffing_lead"], [], "senior_staff")).toBe(true);
    // A moderator can also be staff, but a Staffing Lead can't touch their moderator rank.
    expect(canChangeRank(["staffing_lead"], ["moderator"], "staff")).toBe(true);
    expect(canChangeRank(["staffing_lead"], ["moderator"], "moderator")).toBe(false);
    for (const r of ["staffing_lead", "junior_moderator", "admin"] as const)
      expect(canChangeRank(["staffing_lead"], [], r)).toBe(false);
    expect(canChangeRank(["staffing_lead"], ["admin", "staff"], "staff")).toBe(false);
    // Being Staff as well doesn't let a Moderation Lead manage staff.
    expect(canChangeRank(["staff", "moderation_lead"], [], "junior_staff")).toBe(false);
    expect(ranksToGive(["staffing_lead", "moderation_lead"])).toHaveLength(6);
    for (const r of RANK_KEYS)
      expect(canChangeRank(["senior_staff", "senior_moderator"], [], r)).toBe(false);
    expect(ranksToGive(["admin"])).toEqual(RANK_KEYS);
  });

  it("is enforced on the server", async () => {
    const junior = db({ role: "moderator", ranks: ["junior_moderator"] });
    await expect(requireSiteCan(junior, "x", "look")).resolves.toBeUndefined();
    await expect(requireSiteCan(junior, "x", "decide")).rejects.toThrow();
    await expect(
      requireSiteCan(db({ role: "staff", ranks: ["junior_staff"] }), "x", "solve"),
    ).rejects.toThrow();
    await expect(requireSiteCan(db(null), "x", "tickets")).rejects.toThrow();
    await expect(requireSiteCan(db(null, true), "x", "admin")).resolves.toBeUndefined();
    expect(await siteRoleOf(junior, "x")).toBe("moderator");
    expect(siteCan([], "tickets")).toBe(false);
  });
});
