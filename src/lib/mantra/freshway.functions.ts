import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import {
  actionFits,
  devicesOf,
  GAMES,
  FRESHWAY_PLACE_ID,
  gameOf,
  newestRow,
  ORDER_ACTIONS,
  orderStatus,
  orderText,
  orderTone,
  placeFrom,
  SERVER_LIVE_MS,
  TARGETS,
  unitActions,
  unitsOf,
  type Access,
  type AllowedRow,
  type GameVersion,
  type OrderRow,
  type Scope,
  type Stored,
} from "./freshway";
import { freshwayAccess, hashKey, newKey, oldDatabase } from "./freshway.server";
import { nameOf, type Ctx } from "./people.server";
import { limit } from "./rate-limit.server";
import { fetchGameByPlace, fetchGamesChanged, fetchUserByName } from "./roblox.server";

// The private FreshWay Network page. Anyone not on the list gets null or "Not found", so the
// page looks like it doesn't exist. Every action checks the list again.

export interface FreshwayServer {
  /** The full number, for orders. Only the start of it is shown. */
  key: string;
  id: string;
  place: number;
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
export interface FreshwayEvent {
  id: string;
  text: string;
  by: string;
  at: string;
  status: string;
  tone: ReturnType<typeof orderTone>;
  server: string | null;
  target: string | null;
}
const event = (o: OrderRow): FreshwayEvent => ({
  id: o.id,
  text: orderText(o),
  by: o.by_name,
  at: o.created_at,
  status: orderStatus(o),
  tone: orderTone(o),
  server: o.server_id?.slice(0, 8) ?? null,
  target: o.target ?? null,
});

type ServerRow = {
  server_id: string;
  place?: number | null;
  version: number;
  players: number;
  max_players: number;
  uptime: number;
  is_off: boolean;
  devices: number;
  online: number;
  problems: { name: string; state: string }[] | null;
  seen_at: string;
  device_list?: Stored;
  watched_at?: string | null;
};
const SERVER =
  "server_id, version, players, max_players, uptime, is_off, devices, online, problems, seen_at";
const server = (s: ServerRow): FreshwayServer => ({
  key: s.server_id,
  id: s.server_id.slice(0, 8),
  place: gameOf(s.place)?.place ?? FRESHWAY_PLACE_ID,
  version: s.version,
  players: s.players,
  maxPlayers: s.max_players,
  uptime: s.uptime,
  off: s.is_off,
  devices: s.devices,
  online: s.online,
  problems: s.problems ?? [],
  seenAt: s.seen_at,
});
const liveSince = () => new Date(Date.now() - SERVER_LIVE_MS).toISOString();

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
  if (["42P01", "PGRST205", "42703", "PGRST204", "23514"].includes(error.code ?? ""))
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
    const live = (columns: string) =>
      db
        .from("freshway_servers")
        .select(columns)
        .gte("seen_at", liveSince())
        .order("players", { ascending: false })
        .limit(200);
    const [servers, orders, settings, newest, changed] = await Promise.all([
      live(`${SERVER}, place`).then((got) => (oldDatabase(got.error) ? live(SERVER) : got)),
      db.from("freshway_orders").select("*").order("created_at", { ascending: false }).limit(1),
      db.from("freshway_settings").select("key_made_at").eq("id", 1).maybeSingle(),
      db
        .from("freshway_servers")
        .select("server_id, version, list_at")
        .in(
          "server_id",
          GAMES.map((g) => newestRow(g.place)),
        ),
      fetchGamesChanged(GAMES.map((g) => g.universe)),
    ]);
    const kept = (newest.data ?? []) as unknown as {
      server_id: string;
      version: number;
      list_at: string | null;
    }[];
    check(servers.error ?? orders.error ?? settings.error);
    return {
      access,
      keyMadeAt:
        access === "owner"
          ? ((settings.data as { key_made_at: string | null } | null)?.key_made_at ?? null)
          : null,
      servers: ((servers.data ?? []) as unknown as ServerRow[]).map(server),
      versions: GAMES.map((g): GameVersion => {
        const row = kept.find((r) => r.server_id === newestRow(g.place));
        return {
          place: g.place,
          version: row?.version ?? null,
          since: row?.list_at ?? null,
          changed: changed.get(g.universe) ?? null,
        };
      }),
      last: ((orders.data ?? []) as unknown as OrderRow[]).map(event)[0] ?? null,
    };
  });

/** One server with all its devices. Looking at it makes that server report more often. */
export const freshwayServer = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ key: z.string().min(8).max(64) }))
  .handler(async ({ context, data }) => {
    await need(context, "view");
    const db = context.supabase;
    const [found, orders] = await Promise.all([
      db
        .from("freshway_servers")
        .select("*")
        .eq("server_id", data.key)
        .gte("seen_at", liveSince())
        .maybeSingle(),
      db
        .from("freshway_orders")
        .select("*")
        .eq("server_id", data.key)
        .order("created_at", { ascending: false })
        .limit(40),
    ]);
    check(found.error ?? orders.error);
    const row = found.data as unknown as ServerRow | null;
    if (!row) return null;
    if (!row.watched_at || Date.now() - Date.parse(row.watched_at) > 10_000)
      await db
        .from("freshway_servers")
        .update({ watched_at: new Date().toISOString() } as never)
        .eq("server_id", data.key);
    return {
      server: server(row),
      devices: devicesOf(row.device_list),
      units: unitsOf(row.device_list),
      events: ((orders.data ?? []) as unknown as OrderRow[]).map(event),
    };
  });

const PAGE = 30;
export const freshwayHistory = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      show: z.enum(["all", "network", "servers", "devices"]),
      before: z.string().datetime({ offset: true }).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await need(context, "view");
    const ask = (filter: boolean) => {
      let q = context.supabase.from("freshway_orders").select("*");
      if (data.before) q = q.lt("created_at", data.before);
      if (filter && data.show === "network") q = q.is("server_id", null);
      if (filter && data.show === "servers") q = q.not("server_id", "is", null).is("target", null);
      if (filter && data.show === "devices") q = q.not("target", "is", null);
      return q.order("created_at", { ascending: false }).limit(PAGE + 1);
    };
    let got = await ask(true);
    // Before the database update there were only orders for the whole network.
    if (oldDatabase(got.error)) {
      if (data.show === "servers" || data.show === "devices") return { events: [], more: false };
      got = await ask(false);
    }
    check(got.error);
    const rows = (got.data ?? []) as unknown as OrderRow[];
    return { events: rows.slice(0, PAGE).map(event), more: rows.length > PAGE };
  });

export const freshwayOrder = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      action: z.enum(ORDER_ACTIONS),
      server: z.string().min(8).max(64).optional(),
      /** The game an order for all servers is for. */
      place: z
        .number()
        .int()
        .refine((p) => !!gameOf(p))
        .default(FRESHWAY_PLACE_ID),
      target: z.object({ kind: z.enum(TARGETS), id: z.string().min(1).max(40) }).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await need(context, "control");
    limit("freshway-order", 60, 5, context.userId);
    const scope: Scope = data.target ? data.target.kind : data.server ? "server" : "network";
    if (!actionFits(scope, data.action) || (data.target && !data.server))
      throw new Error("That does not work here.");
    const db = context.supabase;
    let live = db.from("freshway_servers").select("*").gte("seen_at", liveSince());
    if (data.server) live = live.eq("server_id", data.server);
    const { data: found, error: liveError } = await live.limit(data.server ? 1 : 200);
    check(liveError);
    const row = ((found ?? []) as unknown as ServerRow[]).find(
      (s) => data.server || gameOf(s.place)?.place === data.place,
    );
    if (!row)
      throw new Error(
        data.server
          ? "That server has closed."
          : "No game servers are online right now, so there is nothing to tell.",
      );
    let name: string | null = null;
    if (data.target) {
      const { kind, id } = data.target;
      if (kind === "unit" || kind === "units") {
        const unit = unitsOf(row.device_list).find(
          (u) => (kind === "unit" ? u.key : u.kind) === id,
        );
        if (!unit || (kind === "units" && id !== "Sender" && id !== "Receiver"))
          throw new Error("That is not on this server anymore.");
        if (kind === "unit" && !unitActions(unit).includes(data.action))
          throw new Error("That does not work here right now.");
        name = kind === "unit" ? unit.name : `${id}s`;
      } else {
        const device = devicesOf(row.device_list)?.find(
          (d) => (kind === "device" ? d.id : d.group) === id,
        );
        if (!device) throw new Error("That device is not on this server anymore.");
        name = kind === "device" ? device.name : device.group;
      }
    }
    // A newer order for the same thing takes the place of one that is still waiting.
    const waiting = await db.from("freshway_orders").select("*").is("result", null).limit(200);
    check(waiting.error);
    const old = ((waiting.data ?? []) as unknown as OrderRow[])
      .filter(
        (o) =>
          (o.server_id ?? null) === (data.server ?? null) &&
          (o.target ?? null) === (data.target?.id ?? null) &&
          (!!data.server || gameOf(o.place)?.place === data.place) &&
          (!o.server_id || !o.taken_at),
      )
      .map((o) => o.id);
    if (old.length)
      check(
        (
          await db
            .from("freshway_orders")
            .update({ result: "Replaced" } as never)
            .in("id", old)
            .is("result", null)
        ).error,
      );
    const { error } = await db.from("freshway_orders").insert({
      action: data.action,
      by_user: context.userId,
      by_name: nameOf(context),
      ...(data.server ? { server_id: data.server } : {}),
      ...(!data.server && data.place !== FRESHWAY_PLACE_ID ? { place: data.place } : {}),
      ...(data.target
        ? { target_kind: data.target.kind, target: data.target.id, target_name: name }
        : {}),
    } as never);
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
      const own = GAMES.find((g) => g.place === game.placeId || g.place === Number(place));
      if (own) throw new Error(`${own.name} can always use them.`);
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
