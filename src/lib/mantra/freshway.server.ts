import {
  accessOf,
  allowedBody,
  canTake,
  FRESHWAY_PLACE_ID,
  gameOf,
  mayUse,
  newestRow,
  slidesBody,
  SYNC_SECONDS,
  syncBody,
  WATCH_MS,
  WATCHED_SECONDS,
  type AllowedRow,
  type OrderRow,
} from "./freshway";
import { LOCAL_ADMIN_ID } from "./local-dev";
import { isLocalDevRequest } from "./local-dev.server";
import type { Db } from "./people.server";
import { underLimit } from "./rate-limit.server";
import { fetchRobloxGroup } from "./roblox.server";
import { safeEqual, serviceClient } from "./service.server";

export async function hashKey(key: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return `fw_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** What someone may do on the page. Null for everyone who isn't on the list. */
export async function freshwayAccess(context: {
  supabase: Db;
  userId: string;
  user: { user_metadata?: Record<string, unknown> };
}) {
  if (context.userId === LOCAL_ADMIN_ID && isLocalDevRequest()) return "owner" as const;
  const roblox = context.user.user_metadata?.["roblox_id"];
  if (accessOf(roblox, null) === "owner") return "owner" as const;
  // Before the database update nobody is on the list, so an error means no.
  const { data } = await context.supabase
    .from("freshway_access")
    .select("can_control")
    .eq("user_id", context.userId)
    .maybeSingle();
  return accessOf(roblox, data as { can_control: boolean } | null);
}

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

/** Another game asks if it may use the systems. The answer is only yes or no. */
export async function handleAllowed(request: Request) {
  const parsed = allowedBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply(400, { allowed: false });
  const ask = parsed.data;
  if (gameOf(ask.place)) return reply(200, { allowed: true });
  if (!underLimit(`freshway-allowed:${ask.game}`, 120, 60_000))
    return reply(429, { allowed: false });
  try {
    const { data, error } = await serviceClient()
      .from("freshway_allowed")
      .select("kind, roblox_id")
      .limit(1000);
    if (error) return reply(503, { allowed: false });
    const list = (data ?? []) as unknown as Pick<AllowedRow, "kind" | "roblox_id">[];
    if (mayUse(list, ask.game, ask.group ? null : ask.owner)) return reply(200, { allowed: true });
    // A group's game counts for the person who owns the group.
    if (!ask.group || !list.some((r) => r.kind === "user")) return reply(200, { allowed: false });
    const group = await fetchRobloxGroup(String(ask.owner));
    return reply(200, { allowed: mayUse(list, ask.game, group.ownerId) });
  } catch {
    return reply(503, { allowed: false });
  }
}

/** The database hasn't had the newest docs/freshway-network.sql yet. */
export const oldDatabase = (error: { code?: string } | null) =>
  ["42703", "PGRST204"].includes(error?.code ?? "");

/**
 * Hands out orders. The newest one for a whole game goes to one of its servers only, which passes
 * it on to all the others. Orders for this server alone all come along.
 */
async function takeOrders(db: Db, server: string, place: number) {
  const { data } = await db
    .from("freshway_orders")
    .select("*")
    .is("result", null)
    .order("created_at", { ascending: false })
    .limit(60);
  const waiting = (data ?? []) as unknown as OrderRow[];
  const now = new Date().toISOString();
  const wide = waiting.find((o) => !o.server_id && gameOf(o.place)?.place === place);
  let order = null;
  if (wide && canTake(wide)) {
    const update = db
      .from("freshway_orders")
      .update({ taken_at: now } as never)
      .eq("id", wide.id)
      .is("result", null);
    // Only the first server to write wins; the others get no row back.
    const mine = wide.taken_at ? update.eq("taken_at", wide.taken_at) : update.is("taken_at", null);
    const { data: got } = await mine.select("id");
    if (got?.length) order = { id: wide.id, action: wide.action, by: wide.by_name };
  }
  const own = waiting
    .filter((o) => o.server_id === server && canTake(o))
    .reverse()
    .slice(0, 10);
  if (own.length)
    await db
      .from("freshway_orders")
      .update({ taken_at: now } as never)
      .in(
        "id",
        own.map((o) => o.id),
      );
  return {
    order,
    orders: own.map((o) => ({
      id: o.id,
      action: o.action,
      by: o.by_name,
      kind: o.target_kind ?? "server",
      target: o.target ?? "",
      name: o.target_name ?? "",
    })),
  };
}

/** Checks the network key a game sends. Gives the database, or the answer that says no. */
async function openFor(request: Request): Promise<Db | Response> {
  const key = request.headers
    .get("authorization")
    ?.replace(/^Bearer\s+/i, "")
    .trim();
  if (!key || !/^fw_[a-f0-9]{48}$/.test(key)) return reply(404, { error: "Not found" });
  let db: Db;
  try {
    db = serviceClient();
  } catch {
    return reply(503, { error: "Not ready" });
  }
  const { data: settings, error } = await db
    .from("freshway_settings")
    .select("key_hash")
    .eq("id", 1)
    .maybeSingle();
  if (error) return reply(503, { error: "Not ready" });
  const saved = (settings as { key_hash: string | null } | null)?.key_hash;
  if (!saved || !safeEqual(saved, await hashKey(key))) return reply(404, { error: "Not found" });
  return db;
}

/** When the slides last changed, so games only ask for them when there is something new. */
async function slidesStamp(db: Db) {
  const { data } = await db
    .from("freshway_slides")
    .select("changed")
    .order("changed", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as { changed: number } | null)?.changed;
}

type SlidesRow = {
  id: string;
  name: string;
  by_name: string | null;
  updated: number;
  gone: boolean;
  template: boolean;
  data: unknown;
  changed: number;
};

const LIVE_ROW = "live";
const SOUNDS_ROW = "sounds";
const SLIDES_PAGE = 5;

/** Keeps slides the same in every game: saves what one game sends and hands it to the others. */
export async function handleSlides(request: Request) {
  const db = await openFor(request);
  if (db instanceof Response) return db;
  if (Number(request.headers.get("content-length") ?? 0) > 400_000)
    return reply(413, { error: "Too big" });
  const parsed = slidesBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !gameOf(parsed.data.place)) return reply(400, { error: "Bad slides" });
  const { put, live, sounds, since = 0, server } = parsed.data;
  if (!underLimit(`freshway-slides:${server}`, 120, 60_000))
    return reply(429, { error: "Slow down" });

  const change = put
    ? {
        p_id: put.id,
        p_name: put.name,
        p_by: put.by ?? null,
        p_updated: put.updated,
        p_gone: put.gone ?? false,
        p_template: put.template ?? false,
        p_data: put.gone ? [] : put.slides,
      }
    : live
      ? {
          p_id: LIVE_ROW,
          p_name: "Live",
          p_by: live.by ?? null,
          p_updated: live.at,
          p_gone: false,
          p_template: false,
          p_data: live,
        }
      : sounds
        ? {
            p_id: SOUNDS_ROW,
            p_name: "Sounds",
            p_by: null,
            p_updated: sounds.at,
            p_gone: false,
            p_template: false,
            p_data: sounds,
          }
        : null;
  if (change) {
    const { error } = await db.rpc("freshway_keep_slides" as never, change as never);
    return error ? reply(503, { error: "Not ready" }) : reply(200, { ok: true });
  }

  const table = () => db.from("freshway_slides").select("*");
  const [news, showing, heard] = await Promise.all([
    table()
      .neq("id", LIVE_ROW)
      .neq("id", SOUNDS_ROW)
      .gt("changed", since)
      .order("changed", { ascending: true })
      .limit(SLIDES_PAGE),
    table().eq("id", LIVE_ROW).maybeSingle(),
    table().eq("id", SOUNDS_ROW).maybeSingle(),
  ]);
  if (news.error || showing.error || heard.error) return reply(503, { error: "Not ready" });
  const rows = (news.data ?? []) as unknown as SlidesRow[];
  const now = showing.data as unknown as SlidesRow | null;
  const more = rows.length === SLIDES_PAGE;
  return reply(200, {
    decks: rows.map((r) => ({
      id: r.id,
      name: r.name,
      by: r.by_name ?? "",
      updated: r.updated,
      gone: r.gone,
      template: r.template,
      slides: r.data,
    })),
    live: now?.data ?? null,
    sounds: (heard.data as unknown as SlidesRow | null)?.data ?? null,
    stamp: rows.at(-1)?.changed ?? since,
    more,
  });
}

/**
 * Remembers the newest version of a game and gives it back, so every server hears about a new one.
 * Its row looks like a server that was never seen, so it is never shown as one.
 */
async function newestVersion(db: Db, place: number, version: number) {
  const id = newestRow(place);
  const { data, error } = await db
    .from("freshway_servers")
    .select("version")
    .eq("server_id", id)
    .maybeSingle();
  if (error) return version;
  const known = (data as { version: number } | null)?.version ?? 0;
  if (version <= known) return known;
  await db.from("freshway_servers").upsert(
    {
      server_id: id,
      version,
      seen_at: new Date(0).toISOString(),
      list_at: new Date().toISOString(),
    } as never,
    { onConflict: "server_id" },
  );
  return version;
}

/** The game calls this about every 15 seconds: it reports how it is doing and gets orders back. */
export async function handleSync(request: Request) {
  const db = await openFor(request);
  if (db instanceof Response) return db;
  const parsed = syncBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !gameOf(parsed.data.place)) return reply(400, { error: "Bad report" });
  const s = parsed.data;
  if (!underLimit(`freshway:${s.server}`, 60, 60_000)) return reply(429, { error: "Slow down" });

  await Promise.all(
    [...(s.done ? [s.done] : []), ...s.results].map((d) =>
      db
        .from("freshway_orders")
        .update({ result: d.result } as never)
        .eq("id", d.id)
        .is("result", null),
    ),
  );
  if (s.closing) {
    await db.from("freshway_servers").delete().eq("server_id", s.server);
    return reply(200, { order: null });
  }
  const seen = new Date().toISOString();
  const row = {
    server_id: s.server,
    version: s.version,
    players: s.players,
    max_players: s.max,
    uptime: s.uptime,
    is_off: s.off,
    devices: s.devices,
    online: s.online,
    problems: s.problems,
    seen_at: seen,
  };
  const table = () => db.from("freshway_servers");
  const full = {
    ...row,
    ...(s.list
      ? { device_list: s.units ? { devices: s.list, units: s.units } : s.list, list_at: seen }
      : {}),
  };
  const store = (values: object) =>
    table()
      .upsert(values as never, { onConflict: "server_id" })
      .select("list_at, watched_at")
      .maybeSingle();
  let stored = await store({ ...full, place: s.place });
  if (oldDatabase(stored.error)) {
    // Without the place column only FreshWay Shopping can be told apart from other games.
    if (s.place !== FRESHWAY_PLACE_ID) return reply(503, { error: "Not ready" });
    stored = await store(full);
  }
  let failed = stored.error;
  if (oldDatabase(failed))
    failed = (await table().upsert(row as never, { onConflict: "server_id" })).error;
  if (failed) return reply(503, { error: "Not ready" });
  const state = stored.data as { list_at: string | null; watched_at: string | null } | null;
  const watched = !!state?.watched_at && Date.now() - Date.parse(state.watched_at) < WATCH_MS;
  const [orders, slides, newest] = await Promise.all([
    takeOrders(db, s.server, s.place),
    slidesStamp(db),
    newestVersion(db, s.place, s.version),
  ]);
  return reply(200, {
    ...orders,
    slides,
    newest,
    // The device list only travels when it changed, or when it is missing here.
    need: !!state && !state.list_at,
    next: watched ? WATCHED_SECONDS : SYNC_SECONDS,
  });
}
