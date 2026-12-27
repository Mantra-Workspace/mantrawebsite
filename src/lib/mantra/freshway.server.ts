import {
  accessOf,
  allowedBody,
  canTake,
  FRESHWAY_PLACE_ID,
  mayUse,
  syncBody,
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
  if (ask.place === FRESHWAY_PLACE_ID) return reply(200, { allowed: true });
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

/** Gives the newest order to one server only. That server passes it on to all the others. */
async function takeOrder(db: Db) {
  const { data } = await db
    .from("freshway_orders")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1);
  const order = ((data ?? []) as unknown as OrderRow[])[0];
  if (!order || !canTake(order)) return null;
  const update = db
    .from("freshway_orders")
    .update({ taken_at: new Date().toISOString() } as never)
    .eq("id", order.id)
    .is("result", null);
  // Only the first server to write wins; the others get no row back.
  const mine = order.taken_at ? update.eq("taken_at", order.taken_at) : update.is("taken_at", null);
  const { data: got } = await mine.select("id");
  return got?.length ? { id: order.id, action: order.action, by: order.by_name } : null;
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
  if (!parsed.success || parsed.data.place !== FRESHWAY_PLACE_ID)
    return reply(400, { error: "Bad report" });
  const s = parsed.data;
  if (!underLimit(`freshway:${s.server}`, 20, 60_000)) return reply(429, { error: "Slow down" });

  if (s.done) {
    await db
      .from("freshway_orders")
      .update({ result: s.done.result } as never)
      .eq("id", s.done.id)
      .is("result", null);
  }
  if (s.closing) {
    await db.from("freshway_servers").delete().eq("server_id", s.server);
    return reply(200, { order: null });
  }
  const { error: failed } = await db.from("freshway_servers").upsert(
    {
      server_id: s.server,
      version: s.version,
      players: s.players,
      max_players: s.max,
      uptime: s.uptime,
      is_off: s.off,
      devices: s.devices,
      online: s.online,
      problems: s.problems,
      seen_at: new Date().toISOString(),
    } as never,
    { onConflict: "server_id" },
  );
  if (failed) return reply(503, { error: "Not ready" });
  return reply(200, { order: await takeOrder(db) });
}
