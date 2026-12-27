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

export const ORDER_ACTIONS = ["restart", "off", "on"] as const;
export type OrderAction = (typeof ORDER_ACTIONS)[number];
export type Access = "owner" | "control" | "view";

export interface OrderRow {
  id: string;
  action: OrderAction;
  by_name: string;
  taken_at: string | null;
  result: string | null;
  created_at: string;
}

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

/** What the history says about an order. */
export function orderStatus(o: OrderRow, now = Date.now()) {
  switch (o.result ?? null) {
    case "All":
      return "Done";
    case "Wait":
      return "Too soon after the last one";
    case "Shut":
      return "The network was off";
    case "Replaced":
      return "Replaced by a newer one";
    case null:
      if (now - Date.parse(o.created_at) > ORDER_LIVE_MS) return "No server answered";
      return o.taken_at ? "Sending to all servers" : "Waiting for a server";
    default:
      return "Did not work";
  }
}

export function accessOf(
  robloxId: unknown,
  row: { can_control: boolean } | null | undefined,
): Access | null {
  if (String(robloxId ?? "") === FRESHWAY_OWNER_ROBLOX_ID) return "owner";
  return row ? (row.can_control ? "control" : "view") : null;
}
