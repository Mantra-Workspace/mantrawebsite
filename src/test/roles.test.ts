import { describe, expect, it } from "vitest";
import { hasRole, ROLE_PERMS, withRolePerms } from "@/lib/mantra/roles";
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

  it("adds permissions, never admin, and never takes any away", () => {
    expect(ROLE_PERMS.some((p) => p.key === "admin")).toBe(false);
    const out = withRolePerms({ ...none, wall: true }, ["sessions", "admin", "nonsense"]);
    expect(out.sessions).toBe(true);
    expect(out.wall).toBe(true);
    expect(out.admin).toBe(false);
    expect(Object.keys(out).sort()).toEqual(Object.keys(none).sort());
  });
});
