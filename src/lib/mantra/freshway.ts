import { z } from "zod";

// FreshWay Network: rules shared by the private page and the game connection.

/** The owner's Roblox account (ramoo123344). Only a proven Roblox login counts, never a name. */
export const FRESHWAY_OWNER_ROBLOX_ID = "2268997191";
export const FRESHWAY_PLACE_ID = 106625028886718;

/** A server that has been quiet this long has closed. */
export const SERVER_LIVE_MS = 100_000;
/** An order nobody finished in this time is given up. */
export const ORDER_LIVE_MS = 5 * 60_000;
/** A server that took an order but never answered: another one may try. */
export const ORDER_RETRY_MS = 90_000;

/** How often a server reports, and how often while someone has its devices open. */
export const SYNC_SECONDS = 15;
export const WATCHED_SECONDS = 4;
export const WATCH_MS = 25_000;

export const ORDER_ACTIONS = [
  "restart",
  "off",
  "on",
  "fix",
  "hold",
  "maintenance",
  "release",
  "test",
] as const;
export type OrderAction = (typeof ORDER_ACTIONS)[number];
export type Access = "owner" | "control" | "view";

/** What an order is for: the whole network, one server, a kind of device, or one device. */
export type Scope = "network" | "server" | "group" | "device";
const SCOPE_ACTIONS: Record<Scope, readonly OrderAction[]> = {
  network: ["restart", "off", "on"],
  server: ["restart", "off", "on", "fix"],
  group: ["restart", "off", "on", "hold", "maintenance", "release"],
  device: ["restart", "off", "on", "hold", "maintenance", "release", "test"],
};
export const actionFits = (scope: Scope, action: OrderAction) =>
  SCOPE_ACTIONS[scope].includes(action);

export interface OrderRow {
  id: string;
  action: OrderAction;
  by_name: string;
  taken_at: string | null;
  result: string | null;
  created_at: string;
  server_id?: string | null;
  target_kind?: "group" | "device" | null;
  target?: string | null;
  target_name?: string | null;
}

export const deviceBody = z.object({
  id: z.string().min(1).max(40),
  name: z.string().max(80),
  group: z.string().max(40),
  state: z.string().max(20),
  hold: z.string().max(20).optional(),
  backup: z.boolean().optional(),
  /** Always stays on. */
  keep: z.boolean().optional(),
  /** Can't be put on hold. */
  noHold: z.boolean().optional(),
});
export type Device = z.infer<typeof deviceBody>;
const RESULT = /^(All|Done|Wait|Shut|Failed|Off|Last|Fire|Keep|Exit|Gone|Backup|Ping \d{1,6})$/;

export const syncBody = z.object({
  place: z.number().int(),
  server: z.string().trim().min(8).max(64),
  version: z.number().int().min(0).max(2_000_000_000),
  players: z.number().int().min(0).max(1000),
  max: z.number().int().min(0).max(1000),
  uptime: z.number().min(0).max(1e9).transform(Math.floor),
  off: z.boolean(),
  devices: z.number().int().min(0).max(5000),
  online: z.number().int().min(0).max(5000),
  problems: z
    .array(z.object({ name: z.string().max(80), state: z.string().max(40) }))
    .max(40)
    .default([]),
  closing: z.boolean().default(false),
  done: z
    .object({ id: z.string().uuid(), result: z.enum(["All", "Wait", "Shut", "Failed"]) })
    .optional(),
  results: z
    .array(z.object({ id: z.string().uuid(), result: z.string().regex(RESULT) }))
    .max(20)
    .default([]),
  list: z.array(deviceBody).max(400).optional(),
});
export type SyncBody = z.infer<typeof syncBody>;

/** What a game says about itself when it asks to use the systems. */
export const allowedBody = z.object({
  place: z.number().int().positive(),
  game: z.number().int().positive(),
  owner: z.number().int().positive(),
  group: z.boolean(),
});
export interface AllowedRow {
  id: string;
  kind: "game" | "user";
  roblox_id: number;
  name: string;
}

/** A game may use the systems when it's on the list itself, or when the person who owns it is. */
export function mayUse(
  list: Pick<AllowedRow, "kind" | "roblox_id">[],
  game: number,
  user: number | null,
) {
  return list.some((r) => Number(r.roblox_id) === (r.kind === "game" ? game : user));
}

/** The number in a game's link, or the number itself. */
export function placeFrom(text: string) {
  return (
    /(?:roblox\.com\/(?:[a-z-]+\/)?games\/|^)(\d{3,16})(?:\D|$)/i.exec(text.trim())?.[1] ?? null
  );
}

/** Can this order be handed to a server now? */
export function canTake(o: OrderRow, now = Date.now()) {
  if (o.result || now - Date.parse(o.created_at) > ORDER_LIVE_MS) return false;
  return !o.taken_at || now - Date.parse(o.taken_at) > ORDER_RETRY_MS;
}

const RESULTS: Record<string, string> = {
  All: "Done",
  Done: "Done",
  Wait: "Too soon after the last one",
  Shut: "The network was off",
  Replaced: "Replaced by a newer one",
  Off: "It was switched off",
  Last: "Kept on, it is the last one working",
  Fire: "The fire system always stays on",
  Keep: "This server always stays on",
  Exit: "Exit buttons always stay on",
  Gone: "The device was not found",
  Backup: "Working on the backup connection",
};

/** What the history says about an order. */
export function orderStatus(o: OrderRow, now = Date.now()) {
  if (o.result) {
    const ping = /^Ping (\d+)$/.exec(o.result);
    return ping ? `Working, ${ping[1]} ms` : (RESULTS[o.result] ?? "Did not work");
  }
  if (now - Date.parse(o.created_at) > ORDER_LIVE_MS) return "No server answered";
  if (o.server_id) return "Sending";
  return o.taken_at ? "Sending to all servers" : "Waiting for a server";
}

export function orderTone(o: OrderRow, now = Date.now()): "good" | "wait" | "bad" | "plain" {
  if (!o.result) return now - Date.parse(o.created_at) > ORDER_LIVE_MS ? "bad" : "wait";
  if (/^(All|Done|Ping \d+)$/.test(o.result)) return "good";
  return o.result === "Replaced" ? "plain" : "bad";
}

const VERBS: Record<OrderAction, string> = {
  restart: "Restarted",
  off: "Switched off",
  on: "Switched on",
  fix: "Fixed problems on",
  hold: "Put on hold:",
  maintenance: "Started maintenance:",
  release: "Back to normal:",
  test: "Tested",
};

/** One line that says what an order did. */
export function orderText(o: OrderRow) {
  const verb = VERBS[o.action] ?? "Changed";
  if (!o.server_id) return `${verb} the network on all servers`;
  if (!o.target) return o.action === "fix" ? "Fixed problems on one server" : `${verb} one server`;
  const name = o.target_name ?? "a device";
  return o.target_kind === "group" ? `${verb} all ${name.toLowerCase()}` : `${verb} ${name}`;
}

/** Does this device need someone to look at it? */
export const hasProblem = (d: Device) => !d.hold && (d.state !== "Online" || !!d.backup);

export function accessOf(
  robloxId: unknown,
  row: { can_control: boolean } | null | undefined,
): Access | null {
  if (String(robloxId ?? "") === FRESHWAY_OWNER_ROBLOX_ID) return "owner";
  return row ? (row.can_control ? "control" : "view") : null;
}
