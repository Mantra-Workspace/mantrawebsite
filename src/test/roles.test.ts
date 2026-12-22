import { describe, expect, it } from "vitest";
import { freeName, hasRole, READY_ROLES, ROLE_PERMS, withRolePerms } from "@/lib/mantra/roles";
import { PERMS, type PermSet } from "@/lib/mantra/perms";

const none = Object.fromEntries(PERMS.map((p) => [p.key, false])) as PermSet;

describe("workspace roles", () => {
  it("gives a role by rank or by hand", () => {
    const role = { ranks: [10], people: ["a"] };
    expect(hasRole(role, { userId: "b", rank: 10 })).toBe(true);
    expect(hasRole(role, { userId: "a", rank: 1 })).toBe(true);
    expect(hasRole(role, { userId: "b", rank: 1 })).toBe(false);
    expect(hasRole({ ranks: [0], people: [] }, { userId: null, rank: 0 })).toBe(false);
  });

  it("has ready-made ladders where each step keeps what the one before could do", () => {
    const names = READY_ROLES.flatMap((g) => g.roles.map((r) => r.name.toLowerCase()));
    expect(new Set(names).size).toBe(names.length);
    for (const g of READY_ROLES.slice(0, 2)) {
      expect(g.roles).toHaveLength(4);
      g.roles.slice(1).forEach((r, i) => {
        for (const p of g.roles[i]!.perms) expect(r.perms).toContain(p);
        expect(r.perms).not.toContain("admin");
      });
    }
  });

  it("adds permissions, never admin, and never takes any away", () => {
    expect(ROLE_PERMS.some((p) => p.key === "admin")).toBe(false);
    const out = withRolePerms({ ...none, wall: true }, ["sessions", "admin", "nonsense"]);
    expect(out.sessions).toBe(true);
    expect(out.wall).toBe(true);
    expect(out.admin).toBe(false);
    expect(Object.keys(out).sort()).toEqual(Object.keys(none).sort());
  });

  it("counts people who have a copied role in Discord", () => {
    const role = { ranks: [], people: [], discord_people: ["111"] };
    expect(hasRole(role, { userId: null, rank: 5, discordId: "111" })).toBe(true);
    expect(hasRole(role, { userId: null, rank: 5, discordId: "222" })).toBe(false);
    expect(hasRole(role, { userId: null, rank: 5, discordId: null })).toBe(false);
  });

  it("finds a free name when Discord has two roles with the same name", () => {
    expect(freeName(" Staff ", [])).toBe("Staff");
    expect(freeName("Staff", ["staff"])).toBe("Staff (Discord)");
    expect(freeName("Staff", ["Staff", "Staff (Discord)"])).toBe("Staff (Discord 2)");
    expect(freeName("x".repeat(100), ["x".repeat(60)])).toHaveLength(60);
  });
});
