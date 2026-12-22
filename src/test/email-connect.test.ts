import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// An email account connecting Discord and Roblox, from the button to the session cookie, with
// a pretend database and pretend answers from Discord and Roblox.

type U = {
  id: string;
  email: string;
  user_metadata: Record<string, unknown>;
  app_metadata: Record<string, unknown>;
  last_sign_in_at?: string | null;
  email_confirmed_at?: string | null;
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
          // Like Supabase: metadata is merged in, and only null takes a key away.
          for (const [k, v] of Object.entries(patch)) {
            if (!k.endsWith("_metadata")) Object.assign(u, { [k]: v });
            else {
              const all = Object.entries({ ...u[k as "user_metadata"], ...(v as object) });
              Object.assign(u, { [k]: Object.fromEntries(all.filter(([, x]) => x != null)) });
            }
          }
          return { data: { user: structuredClone(u) }, error: null };
        },
        createUser: async (a: Partial<U>) => {
          const u = { id: `new${db.users.length}`, email: "", app_metadata: {}, user_metadata: {} };
          db.users.push({ ...u, ...a });
          return { data: { user: structuredClone(db.users.at(-1)) }, error: null };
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

import { trustedIds, trustedMetadata } from "@/lib/mantra/connected";
import {
  emailConnectCookie,
  endAllSessions,
  getSessionFromRequest,
  handleOAuthRequest,
  loadSessionUser,
  mustConnect,
} from "@/lib/mantra/oauth.server";
import { checkPin, hashPin } from "@/lib/mantra/pin.server";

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

describe("logging in with Discord and Roblox", () => {
  const owner = () => {
    const token = jar.get("mantra_session")!;
    return JSON.parse(atob(token.split(".")[0]!.replace(/-/g, "+").replace(/_/g, "/"))).uid;
  };
  beforeEach(() => jar.clear());

  it("ignores an account where someone typed in another person's IDs", async () => {
    db.users = [
      { ...user("fake", { discord_id: "111", roblox_id: "222" }), last_sign_in_at: "2026-01-01" },
    ];
    await connect("discord");
    expect(await connect("roblox")).toBe("/dashboard");
    expect(owner()).not.toBe("fake");
    expect(db.users.find((u) => u.id === owner())!.app_metadata).toMatchObject({
      mantra_links: { discord: "111", roblox: "222" },
    });
  });

  it("isn't blocked by a planted ID that belongs with someone else", async () => {
    db.users = [
      { ...user("fake", { discord_id: "111", roblox_id: "999" }), last_sign_in_at: "2026-01-01" },
    ];
    await connect("discord");
    expect(await connect("roblox")).toBe("/dashboard");
    expect(owner()).not.toBe("fake");
  });

  it("still opens accounts made before the links were saved", async () => {
    db.users = [user("old", { discord_id: "111", roblox_id: "222" })];
    await connect("roblox");
    await connect("discord");
    expect(owner()).toBe("old");
    expect(db.users).toHaveLength(1);
  });

  it("opens the linked one of two old duplicates and retires the other", async () => {
    const ids = { discord_id: "111", roblox_id: "222" };
    db.users = [
      user("empty", { ...ids, merged_into: "real" }),
      user("real", { ...ids, merged_into: "empty" }),
    ];
    db.rows["verified_accounts"] = [{ discord_id: "111", roblox_user_id: 222, user_id: "real" }];
    db.rows["workspaces"] = [{ owner_id: "real" }];
    await connect("discord");
    await connect("roblox");
    expect(owner()).toBe("real");
    expect(db.users[1]!.user_metadata).not.toHaveProperty("merged_into");
    expect(db.users[0]!.user_metadata).toMatchObject({ merged_into: "real" });
    expect(trustedIds(db.users[0]!).roblox).toBe(null);
    expect(db.rows["workspaces"]).toEqual([{ owner_id: "real" }]);
  });

  it("hides IDs that were never proven from the rest of the server", () => {
    const typed = { ...user("x", { full_name: "X", roblox_id: "1", roblox_username: "boss" }) };
    expect(trustedMetadata({ ...typed, last_sign_in_at: "2026-01-01" })).toEqual({
      full_name: "X",
    });
    expect(trustedMetadata(typed)).toMatchObject({ roblox_id: "1" });
  });
});

describe("keeping sessions safe", () => {
  it("doesn't take a half-finished sign-in as a session", async () => {
    for (const name of [...jar.keys()]) {
      const stolen = new Request("https://mantra.test/", {
        headers: { cookie: `mantra_session=${jar.get(name)}` },
      });
      expect(await getSessionFromRequest(stolen)).toBe(null);
    }
    expect(jar.size).toBeGreaterThan(0);
  });

  it("refuses a session someone changed", async () => {
    await connect("discord");
    await connect("roblox");
    expect(await getSessionFromRequest(ask("/"))).toMatchObject({ uid: ME });
    const [body = "", sig] = jar.get("mantra_session")!.split(".");
    const forged = btoa(atob(body).replace(`"${ME}"`, '"someone"')).replace(/=+$/, "");
    jar.set("mantra_session", `${forged}.${sig}`);
    expect(await getSessionFromRequest(ask("/"))).toBe(null);
  });

  it("ends old sessions after signing out everywhere", async () => {
    await connect("discord");
    await connect("roblox");
    const session = (await getSessionFromRequest(ask("/")))!;
    expect(await loadSessionUser(session)).toMatchObject({ id: ME });
    await new Promise((r) => setTimeout(r, 5));
    await endAllSessions(ME);
    expect(await loadSessionUser(session)).toBe(null);
    expect(await loadSessionUser({ ...session, iat: Date.now() + 1 })).toMatchObject({ id: ME });
  });

  it("never sends people to another site after signing in", async () => {
    jar.clear();
    const start = (await handleOAuthRequest(ask("/auth/discord?next=/%5Cevil.test")))!;
    keep(start.headers);
    const state = new URL(start.headers.get("location")!).searchParams.get("state");
    const end = (await handleOAuthRequest(ask(`/auth/discord/callback?code=x&state=${state}`)))!;
    keep(end.headers);
    expect(end.headers.get("location")).not.toContain("evil");
    expect(await connect("roblox")).not.toContain("evil");
  });
});

describe("PIN tries", () => {
  it("counts guesses sent at the same time, and locks after five", async () => {
    const pin_hash = await hashPin("4829");
    db.rows["account_pins"] = [{ user_id: ME, pin_hash, failed_attempts: 0, locked_until: null }];
    const pin = () => db.rows["account_pins"]![0]!;
    const all = await Promise.all(["1111", "2222", "4829"].map((p) => checkPin(ME, p)));
    // Only one of them was looked at. The others were turned away.
    expect(all.filter((r) => r.error?.includes("could not be checked"))).toHaveLength(2);
    Object.assign(pin(), { failed_attempts: 4, locked_until: null });
    expect((await checkPin(ME, "1111")).error).toContain("15 minutes");
    expect((await checkPin(ME, "4829")).ok).toBe(false);
    Object.assign(pin(), { locked_until: null });
    expect(await checkPin(ME, "4829")).toEqual({ ok: true });
    expect(pin()["failed_attempts"]).toBe(0);
  });
});
