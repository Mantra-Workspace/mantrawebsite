import {
  accessOf,
  allowedBody,
  canTake,
  FRESHWAY_PLACE_ID,
  gameOf,
  mayUse,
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

/** The game calls this about every 15 seconds: it reports how it is doing and gets orders back. */
export async function handleSync(request: Request) {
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
  return reply(200, {
    ...(await takeOrders(db, s.server, s.place)),
    // The device list only travels when it changed, or when it is missing here.
    need: !!state && !state.list_at,
    next: watched ? WATCHED_SECONDS : SYNC_SECONDS,
  });
}
