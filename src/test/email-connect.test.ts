import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// An email account connecting Discord and Roblox, from the button to the session cookie, with
// a pretend database and pretend answers from Discord and Roblox.

type U = {
  id: string;
  email: string;
  user_metadata: Record<string, unknown>;
  app_metadata: Record<string, unknown>;
};
const db = vi.hoisted(() => ({
  users: [] as U[],
  rows: {} as Record<string, Record<string, unknown>[]>,
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: structuredClone(db.users) }, error: null }),
        getUserById: async (id: string) => ({
          data: { user: structuredClone(db.users.find((u) => u.id === id) ?? null) },
          error: null,
        }),
        updateUserById: async (id: string, patch: Partial<U>) => {
          const u = db.users.find((x) => x.id === id)!;
          Object.assign(u, patch);
          return { data: { user: u }, error: null };
        },
      },
    },
    from: (table: string) => {
      const rows = (db.rows[table] ??= []);
      const where: [string, unknown][] = [];
      let patch: Record<string, unknown> | null = null;
      let remove = false;
      const hits = () => rows.filter((r) => where.every(([k, v]) => r[k] === v));
      const q = {
        select: () => q,
        limit: () => q,
        eq: (k: string, v: unknown) => (where.push([k, v]), q),
        update: (p: Record<string, unknown>) => ((patch = p), q),
        delete: () => ((remove = true), q),
        insert: async (r: Record<string, unknown>) => (rows.push(r), { error: null }),
        upsert: async (r: Record<string, unknown>) => (rows.push(r), { error: null }),
        maybeSingle: async () => ({ data: hits()[0] ?? null, error: null }),
        then: (done: (v: unknown) => void) => {
          const found = hits();
          if (patch) for (const r of found) Object.assign(r, patch);
          if (remove) for (const r of found) rows.splice(rows.indexOf(r), 1);
          done({ data: found, error: null });
        },
      };
      return q;
    },
  }),
}));

import { emailConnectCookie, handleOAuthRequest, mustConnect } from "@/lib/mantra/oauth.server";

const ME = "me";
const jar = new Map<string, string>();
function keep(headers: Headers | string) {
  const all = typeof headers === "string" ? [headers] : headers.getSetCookie();
  for (const c of all) {
    const [pair = ""] = c.split(";");
    const i = pair.indexOf("=");
    if (c.includes("Max-Age=0")) jar.delete(pair.slice(0, i));
    else jar.set(pair.slice(0, i), pair.slice(i + 1));
  }
}
const ask = (path: string) =>
  new Request(`https://mantra.test${path}`, {
    headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
  });
async function connect(provider: "discord" | "roblox") {
  const start = (await handleOAuthRequest(ask(`/auth/${provider}?next=/dashboard`)))!;
  keep(start.headers);
  const state = new URL(start.headers.get("location")!).searchParams.get("state");
  const end = (await handleOAuthRequest(ask(`/auth/${provider}/callback?code=x&state=${state}`)))!;
  keep(end.headers);
  return end.headers.get("location")!;
}
const me = () => db.users.find((u) => u.id === ME)!;
const user = (id: string, meta = {}, app = {}): U => ({
  id,
  email: `${id}@mail.test`,
  user_metadata: meta,
  app_metadata: app,
});

beforeEach(async () => {
  for (const [k, v] of Object.entries({
    SUPABASE_URL: "https://db.test",
    SUPABASE_SERVICE_ROLE_KEY: "test",
    DISCORD_CLIENT_SECRET: "test",
    ROBLOX_CLIENT_ID: "test",
    ROBLOX_CLIENT_SECRET: "test",
  }))
    vi.stubEnv(k, v);
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(
      url.includes("token")
        ? { access_token: "t" }
        : url.includes("discord")
          ? { id: "111", username: "deer", global_name: "Deer" }
          : { sub: "222", preferred_username: "deer_rbx" },
    ),
  );
  jar.clear();
  db.rows = {};
  db.users = [user(ME, { full_name: "Mel" })];
  keep(await emailConnectCookie(ask("/dashboard"), ME, "/dashboard"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("connecting an email account", () => {
  it("saves nothing after one, and signs in after both", async () => {
    expect(mustConnect(me().app_metadata)).toBe(true);
    expect(await connect("discord")).toBe("/dashboard");
    expect(me().user_metadata).toEqual({ full_name: "Mel" });
    expect(jar.has("mantra_session")).toBe(false);

    expect(await connect("roblox")).toBe("/dashboard");
    expect(jar.has("mantra_session")).toBe(true);
    expect(mustConnect(me().app_metadata)).toBe(false);
    expect(me().user_metadata).toMatchObject({
      full_name: "Mel",
      discord_id: "111",
      roblox_id: "222",
    });
    expect(db.rows["verified_accounts"]).toMatchObject([{ user_id: ME, roblox_user_id: 222 }]);
  });

  it("doesn't believe IDs people wrote into their own details", () => {
    expect(mustConnect({ provider: "email" })).toBe(true);
    const planted = user("x", { discord_id: "111", roblox_id: "222" });
    expect(mustConnect(planted.app_metadata)).toBe(true);
  });

  it("moves an older account's workspaces over", async () => {
    db.users.push(user("old", { discord_id: "111", roblox_id: "222" }));
    db.rows["workspaces"] = [{ id: "w", owner_id: "old" }];
    await connect("roblox");
    await connect("discord");
    expect(db.rows["workspaces"]).toEqual([{ id: "w", owner_id: ME }]);
    const old = db.users.find((u) => u.id === "old")!;
    expect(old.user_metadata["discord_id"]).toBeUndefined();
    expect(old.user_metadata["roblox_id"]).toBeUndefined();
  });

  it.each([
    ["has a PIN", {}, true],
    [
      "is suspended",
      { mantra_moderation: { suspended: { reason: "x", at: "x" }, log: [] } },
      false,
    ],
  ])("leaves an older account alone when it %s", async (_n, app, pin) => {
    db.users.push(user("old", { discord_id: "111", roblox_id: "222" }, app));
    db.rows["workspaces"] = [{ id: "w", owner_id: "old" }];
    if (pin) db.rows["account_pins"] = [{ user_id: "old", pin_hash: "h" }];
    await connect("discord");
    expect(await connect("roblox")).toContain("connect_error=");
    expect(db.rows["workspaces"]).toEqual([{ id: "w", owner_id: "old" }]);
    expect(mustConnect(me().app_metadata)).toBe(true);
    expect(jar.has("mantra_session")).toBe(false);
  });

  it("refuses a Discord that belongs with another Roblox", async () => {
    db.users.push(user("old", { discord_id: "111", roblox_id: "999" }));
    await connect("discord");
    expect(await connect("roblox")).toContain("connect_error=");
    expect(me().user_metadata["discord_id"]).toBeUndefined();
  });

  it("isn't asked for while a login isn't set up", () => {
    vi.stubEnv("ROBLOX_CLIENT_SECRET", "");
    expect(mustConnect({})).toBe(false);
  });
});
