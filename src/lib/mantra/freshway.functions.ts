import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import {
  FRESHWAY_PLACE_ID,
  ORDER_ACTIONS,
  orderStatus,
  placeFrom,
  SERVER_LIVE_MS,
  type Access,
  type AllowedRow,
  type OrderRow,
} from "./freshway";
import { freshwayAccess, hashKey, newKey } from "./freshway.server";
import { nameOf, type Ctx } from "./people.server";
import { limit } from "./rate-limit.server";
import { fetchGameByPlace, fetchUserByName } from "./roblox.server";

// The private FreshWay Network page. Anyone not on the list gets null or "Not found", so the
// page looks like it doesn't exist. Every action checks the list again.

export interface FreshwayServer {
  id: string;
  version: number;
  players: number;
  maxPlayers: number;
  uptime: number;
  off: boolean;
  devices: number;
  online: number;
  problems: { name: string; state: string }[];
  seenAt: string;
}
export interface FreshwayPerson {
  id: string;
  name: string;
  roblox: string | null;
  avatar_url: string | null;
  canControl: boolean;
}

type PgError = { code?: string } | null;
function check(error: PgError) {
  if (!error) return;
  if (["42P01", "PGRST205", "42703", "PGRST204"].includes(error.code ?? ""))
    throw new Error("Mantra database update pending: run docs/freshway-network.sql in Supabase.");
  throw new Error("That did not work. Try again.");
}

async function need(context: Ctx, min: Access) {
  const access = await freshwayAccess(context);
  const rank: Record<Access, number> = { view: 1, control: 2, owner: 3 };
  if (!access || rank[access] < rank[min]) throw new Error("Not found.");
  return access;
}

export const freshwayNetwork = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const access = await freshwayAccess(context);
    if (!access) return null;
    const db = context.supabase;
    const [servers, orders, settings] = await Promise.all([
      db
        .from("freshway_servers")
        .select("*")
        .gte("seen_at", new Date(Date.now() - SERVER_LIVE_MS).toISOString())
        .order("players", { ascending: false })
        .limit(200),
      db.from("freshway_orders").select("*").order("created_at", { ascending: false }).limit(20),
      db.from("freshway_settings").select("key_made_at").eq("id", 1).maybeSingle(),
    ]);
    check(servers.error ?? orders.error ?? settings.error);
    type Row = {
      server_id: string;
      version: number;
      players: number;
      max_players: number;
      uptime: number;
      is_off: boolean;
      devices: number;
      online: number;
      problems: { name: string; state: string }[];
      seen_at: string;
    };
    return {
      access,
      keyMadeAt:
        access === "owner"
          ? ((settings.data as { key_made_at: string | null } | null)?.key_made_at ?? null)
          : null,
      servers: ((servers.data ?? []) as unknown as Row[]).map((s): FreshwayServer => ({
        id: s.server_id.slice(0, 8),
        version: s.version,
        players: s.players,
        maxPlayers: s.max_players,
        uptime: s.uptime,
        off: s.is_off,
        devices: s.devices,
        online: s.online,
        problems: s.problems ?? [],
        seenAt: s.seen_at,
      })),
      history: ((orders.data ?? []) as unknown as OrderRow[]).map((o) => ({
        id: o.id,
        action: o.action,
        by: o.by_name,
        at: o.created_at,
        status: orderStatus(o),
      })),
    };
  });

export const freshwayOrder = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ action: z.enum(ORDER_ACTIONS) }))
  .handler(async ({ context, data }) => {
    await need(context, "control");
    limit("freshway-order", 10, 5, context.userId);
    const db = context.supabase;
    const { data: live, error: liveError } = await db
      .from("freshway_servers")
      .select("server_id")
      .gte("seen_at", new Date(Date.now() - SERVER_LIVE_MS).toISOString())
      .limit(1);
    check(liveError);
    if (!live?.length)
      throw new Error("No game servers are online right now, so there is nothing to tell.");
    const old = await db
      .from("freshway_orders")
      .update({ result: "Replaced" } as never)
      .is("result", null);
    check(old.error);
    const { error } = await db
      .from("freshway_orders")
      .insert({ action: data.action, by_user: context.userId, by_name: nameOf(context) } as never);
    check(error);
    return { ok: true };
  });

/** A new key for the game. Shown once; only its fingerprint is kept. The old key stops working. */
export const freshwayNewKey = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await need(context, "owner");
    limit("freshway-key", 5, 10, context.userId);
    const key = newKey();
    const { error } = await context.supabase
      .from("freshway_settings")
      .upsert(
        { id: 1, key_hash: await hashKey(key), key_made_at: new Date().toISOString() } as never,
        { onConflict: "id" },
      );
    check(error);
    return { key };
  });

type Profile = {
  id: string;
  display_name: string | null;
  roblox_username: string | null;
  avatar_url: string | null;
};
const PROFILE = "id, display_name, roblox_username, avatar_url";
const person = (id: string, p: Profile | undefined, canControl: boolean): FreshwayPerson => ({
  id,
  name: p?.display_name || p?.roblox_username || "No name yet",
  roblox: p?.roblox_username ?? null,
  avatar_url: p?.avatar_url ?? null,
  canControl,
});

export const freshwayPeople = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await need(context, "owner");
    const db = context.supabase;
    const { data, error } = await db.from("freshway_access").select("*").order("created_at");
    check(error);
    const rows = (data ?? []) as unknown as { user_id: string; can_control: boolean }[];
    if (!rows.length) return [];
    const { data: profiles } = await db
      .from("profiles")
      .select(PROFILE)
      .in(
        "id",
        rows.map((r) => r.user_id),
      );
    const byId = new Map(((profiles ?? []) as unknown as Profile[]).map((p) => [p.id, p]));
    return rows.map((r) => person(r.user_id, byId.get(r.user_id), r.can_control));
  });

export const freshwayFind = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ search: z.string().trim().min(2).max(40) }))
  .handler(async ({ context, data }) => {
    await need(context, "owner");
    const like = `%${data.search.replace(/^@/, "").replace(/[\\%_]/g, "\\$&")}%`;
    const db = context.supabase;
    const [a, b] = await Promise.all([
      db.from("profiles").select(PROFILE).ilike("roblox_username", like).limit(8),
      db.from("profiles").select(PROFILE).ilike("display_name", like).limit(8),
    ]);
    check(a.error ?? b.error);
    const found = new Map(
      ([...(a.data ?? []), ...(b.data ?? [])] as unknown as Profile[]).map((p) => [p.id, p]),
    );
    found.delete(context.userId);
    return [...found.values()].slice(0, 8).map((p) => person(p.id, p, false));
  });

/** Lets someone in, changes what they may do, or takes them off the list. */
export const freshwaySetAccess = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ userId: z.string().uuid(), access: z.enum(["none", "view", "control"]) }),
  )
  .handler(async ({ context, data }) => {
    await need(context, "owner");
    if (data.userId === context.userId) throw new Error("You always have access.");
    const table = context.supabase.from("freshway_access");
    const { error } =
      data.access === "none"
        ? await table.delete().eq("user_id", data.userId)
        : await table.upsert(
            {
              user_id: data.userId,
              can_control: data.access === "control",
              added_by: context.userId,
            } as never,
            { onConflict: "user_id" },
          );
    check(error);
    return { ok: true };
  });

/** Other games, and people whose games, may use the systems. */
export const freshwayAllowed = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await need(context, "owner");
    const { data, error } = await context.supabase
      .from("freshway_allowed")
      .select("id, kind, roblox_id, name")
      .order("created_at")
      .limit(1000);
    check(error);
    return (data ?? []) as unknown as AllowedRow[];
  });

export const freshwayAllow = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ kind: z.enum(["game", "user"]), text: z.string().trim().min(3).max(300) }),
  )
  .handler(async ({ context, data }) => {
    await need(context, "owner");
    limit("freshway-allow", 30, 5, context.userId);
    let found: { id: number; name: string };
    if (data.kind === "game") {
      const place = placeFrom(data.text);
      if (!place) throw new Error("Paste the link of the game's Roblox page.");
      const game = await fetchGameByPlace(place).catch(() => {
        throw new Error("That Roblox game could not be found. Check the link.");
      });
      if (game.placeId === FRESHWAY_PLACE_ID || Number(place) === FRESHWAY_PLACE_ID)
        throw new Error("FreshWay Shopping can always use them.");
      // Roblox hides the name of private games.
      const hidden = game.name.startsWith("[");
      found = { id: game.universeId, name: hidden ? `Private game ${place}` : game.name };
    } else {
      const user = await fetchUserByName(data.text.replace(/^@/, ""));
      if (!user) throw new Error("There is no Roblox user with that name.");
      found = { id: user.id, name: user.name };
    }
    const { error } = await context.supabase.from("freshway_allowed").upsert(
      {
        kind: data.kind,
        roblox_id: found.id,
        name: found.name,
        added_by: context.userId,
      } as never,
      { onConflict: "kind,roblox_id" },
    );
    check(error);
    return { name: found.name };
  });

export const freshwayDisallow = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    await need(context, "owner");
    const { error } = await context.supabase.from("freshway_allowed").delete().eq("id", data.id);
    check(error);
    return { ok: true };
  });
