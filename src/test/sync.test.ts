import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextRole } from "@/lib/mantra/roster";
import {
  addToRoster,
  autoSync,
  dropFromRoster,
  type SyncWorkspace,
} from "@/lib/mantra/sync.server";

type Row = Record<string, unknown>;
let db: Record<string, Row[]>;
let ranks: Record<string, number>;

/** Just enough of the Supabase client to run the sync against plain arrays. */
function client() {
  const from = (table: string) => {
    const rows = (db[table] ??= []);
    const tests: ((r: Row) => boolean)[] = [];
    let patch: Row | null = null;
    let remove = false;
    const where = (f: (r: Row) => boolean) => (tests.push(f), q);
    const hits = () => rows.filter((r) => tests.every((t) => t(r)));
    const q: Record<string, unknown> = {
      select: () => q,
      order: () => q,
      limit: () => q,
      eq: (k: string, v: unknown) => where((r) => r[k] === v),
      neq: (k: string, v: unknown) => where((r) => r[k] !== v),
      lt: (k: string, v: number) => where((r) => (r[k] as number) < v),
      gte: (k: string, v: number) => where((r) => (r[k] as number) >= v),
      in: (k: string, v: unknown[]) => where((r) => v.includes(r[k])),
      update: (p: Row) => ((patch = p), q),
      delete: () => ((remove = true), q),
      insert: async (r: Row) => (rows.push(r), { error: null }),
      upsert: async (list: Row | Row[], o: { ignoreDuplicates?: boolean }) => {
        for (const r of [list].flat()) {
          const had = rows.find((x) => x["roblox_user_id"] === r["roblox_user_id"]);
          if (!had) rows.push({ status: "active", source: "roblox", ...r });
          else if (!o.ignoreDuplicates) Object.assign(had, r);
        }
        return { error: null };
      },
      maybeSingle: async () => ({ data: hits()[0] ?? null, error: null }),
      then: (done: (v: unknown) => void) => {
        const found = hits();
        if (patch) for (const r of found) Object.assign(r, patch);
        if (remove) for (const r of found) rows.splice(rows.indexOf(r), 1);
        done({ data: found, error: null });
      },
    };
    return q;
  };
  return { from } as unknown as Parameters<typeof autoSync>[0];
}

const W = "ws";
let n = 0;
beforeEach(() => {
  ranks = { "1": 255, "2": 100, "3": 5 };
  const group = String(++n); // A new group each time: Roblox answers are cached.
  const roles = [
    { id: 11, name: "Guest", rank: 0, memberCount: 9 },
    { id: 12, name: "Fan", rank: 5, memberCount: 1 },
    { id: 13, name: "Mod", rank: 100, memberCount: 1 },
    { id: 14, name: "Owner", rank: 255, memberCount: 1 },
  ];
  vi.stubGlobal("fetch", async (url: string) => {
    const user = /users\/(\d+?)0*?\/groups/.exec(url)?.[1];
    if (user) {
      const role = roles.find((r) => r.rank === (ranks[user] ?? 0))!;
      return Response.json({ data: role.rank ? [{ group: { id: Number(group) }, role }] : [] });
    }
    const role = /roles\/(\d+)\/users/.exec(url)?.[1];
    if (role) {
      const { rank } = roles.find((r) => r.id === Number(role))!;
      const data = Object.keys(ranks)
        .filter((u) => ranks[u] === rank)
        .map((u) => ({ userId: Number(u), username: `u${u}`, displayName: `U${u}` }));
      return Response.json({ data, nextPageCursor: null });
    }
    if (url.endsWith("/roles")) return Response.json({ roles });
    if (url.includes("thumbnails")) return Response.json({ data: [] });
    return Response.json({ id: Number(group), name: "G", description: "", memberCount: 3 });
  });
  const member = (user_id: string, role: string, roblox_rank: number | null) => ({
    workspace_id: W,
    user_id,
    role,
    roblox_rank,
    rank_checked_at: null,
  });
  db = {
    workspaces: [
      {
        id: W,
        owner_id: "a",
        roblox_group_id: group,
        min_staff_rank: 50,
        staff_source: "roblox",
        rank_access: { "100": { role: "manager" } },
        join_min_rank: 0,
        suspended_at: null,
      },
    ],
    workspace_members: [
      member("a", "owner", null),
      member("b", "staff", 5),
      member("c", "staff", 5),
    ],
    verified_accounts: [
      { user_id: "a", roblox_user_id: 1, roblox_username: "u1" },
      { user_id: "b", roblox_user_id: 2, roblox_username: "u2" },
      { user_id: "c", roblox_user_id: 3, roblox_username: "u3" },
    ],
    staff_members: [],
  };
});
afterEach(() => vi.unstubAllGlobals());
const staff = (id: number) => db["staff_members"]!.find((s) => s["roblox_user_id"] === id);

describe("automatic workspace sync", () => {
  it("fills the team with ranks and moves roles along", async () => {
    expect(await autoSync(client(), W)).toEqual({ ran: true });
    expect(staff(1)).toMatchObject({ rank_number: 255, rank_name: "Owner" });
    expect(staff(2)).toMatchObject({ rank_name: "Mod", display_name: "U2" });
    // Below the staff rank, but in the workspace: still shown, with the real rank.
    expect(staff(3)).toMatchObject({ rank_number: 5, rank_name: "Fan", status: "active" });
    const role = Object.fromEntries(
      db["workspace_members"]!.map((m) => [m["user_id"] as string, m["role"]]),
    );
    expect(role).toEqual({ a: "owner", b: "manager", c: "staff" });
  });

  it("waits between runs", async () => {
    await autoSync(client(), W);
    db["staff_members"] = [];
    expect(await autoSync(client(), W)).toEqual({ ran: false });
    expect(db["staff_members"]).toEqual([]);
  });

  it("keeps people added by hand and retires people who lost their staff rank", async () => {
    const old = { workspace_id: W, source: "roblox", status: "active", synced_at: "2020" };
    db["staff_members"] = [
      { ...old, roblox_user_id: 7, rank_number: 0 },
      { ...old, roblox_user_id: 8, rank_number: 100 },
    ];
    await autoSync(client(), W);
    expect(staff(7)!["status"]).toBe("active");
    expect(staff(8)!["status"]).toBe("inactive");
  });

  it("shows someone who joins and takes them off when they leave", async () => {
    const ws = db["workspaces"]![0] as unknown as SyncWorkspace;
    const p = { robloxId: "3", username: "u3", rank: 5, roleName: "Fan" };
    await addToRoster(client(), ws, p);
    expect(staff(3)).toMatchObject({ rank_name: "Fan", status: "active" });
    await dropFromRoster(client(), W, "c");
    expect(staff(3)!["status"]).toBe("inactive");
  });
});

describe("nextRole", () => {
  const rules = { rank_access: { "100": { role: "admin" as const } }, join_min_rank: 10 };
  it("leaves a role set by hand until the rank changes", () => {
    expect(nextRole({ role: "manager", roblox_rank: 100 }, 100, rules, "auto")).toBe("manager");
    expect(nextRole({ role: "manager", roblox_rank: 50 }, 100, rules, "auto")).toBe("admin");
    expect(nextRole({ role: "admin", roblox_rank: null }, 50, rules, "auto")).toBe("admin");
  });
  it("lowers someone who lost their access, and only removes them when asked", () => {
    expect(nextRole({ role: "admin", roblox_rank: 100 }, 0, rules, "auto")).toBe("staff");
    expect(nextRole({ role: "admin", roblox_rank: 100 }, 0, rules, "apply")).toBe("admin");
    expect(nextRole({ role: "admin", roblox_rank: 100 }, 0, rules, "remove")).toBe("remove");
  });
  it("doesn't touch roles when there are no rank rules", () => {
    const none = { rank_access: {}, join_min_rank: 0 };
    expect(nextRole({ role: "admin", roblox_rank: 5 }, 100, none, "apply")).toBe("admin");
    expect(nextRole({ role: "admin", roblox_rank: 5 }, 100, none, "auto")).toBe("admin");
  });
});
