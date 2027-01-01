import { z } from "zod";

// FreshWay Network: rules shared by the private page and the game connection.

/** The owner's Roblox account (ramoo123344). Only a proven Roblox login counts, never a name. */
export const FRESHWAY_OWNER_ROBLOX_ID = "2268997191";
export const FRESHWAY_PLACE_ID = 106625028886718;

/** The games on the network. Each has its own servers, and orders never cross from one to another. */
export const GAMES = [
  { place: FRESHWAY_PLACE_ID, universe: 10405970893, name: "FreshWay Shopping" },
  { place: 73051338329678, universe: 10664593281, name: "Training Centre" },
] as const;
export const gameOf = (place: number | null | undefined) =>
  GAMES.find((g) => g.place === Number(place ?? FRESHWAY_PLACE_ID)) ?? null;

/** The row that remembers a game's newest version after all its servers have closed. */
export const newestRow = (place: number) => `newest:${place}`;

export interface GameVersion {
  place: number;
  /** The newest version a server has run. */
  version: number | null;
  since: string | null;
  /** When Roblox last saw a change. Saving counts too, not only publishing. */
  changed: string | null;
}

/** One line about how far a new version has come. */
export function versionText(newest: number | null, running: number[]) {
  if (!running.length) return "No servers are running. The next one starts on the newest version.";
  const on = running.filter((v) => v >= (newest ?? 0)).length;
  if (on === running.length) return on === 1 ? "The server runs it." : `All ${on} servers run it.`;
  return `${on} of ${running.length} servers run it. The others get it when they restart.`;
}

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

/** What an order is for: the whole network, one server, a kind of device, or one device, one rack,
 * sender or receiver, or all of those of one kind. */
export const TARGETS = ["group", "device", "unit", "units"] as const;
export type Target = (typeof TARGETS)[number];
export type Scope = "network" | "server" | Target;
const SCOPE_ACTIONS: Record<Scope, readonly OrderAction[]> = {
  network: ["restart", "off", "on"],
  server: ["restart", "off", "on", "fix", "hold", "maintenance", "release"],
  group: ["restart", "off", "on", "hold", "maintenance", "release"],
  device: ["restart", "off", "on", "hold", "maintenance", "release", "test"],
  unit: ["restart", "off", "on"],
  units: ["restart", "off", "on"],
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
  target_kind?: Target | null;
  target?: string | null;
  target_name?: string | null;
  /** The game it is for. Empty means FreshWay Shopping. */
  place?: number | null;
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
  /** The server and the sender it works through. */
  server: z.string().max(20).optional(),
  via: z.string().max(20).optional(),
});
export type Device = z.infer<typeof deviceBody>;

/** A rack, sender or receiver in the network room. */
export const unitBody = z.object({
  key: z.string().min(1).max(40),
  name: z.string().max(60),
  kind: z.enum(["Server", "Cloud", "Problems", "Sender", "Receiver"]),
  detail: z.string().max(100),
  state: z.string().max(20),
  facts: z.array(z.tuple([z.string().max(30), z.string().max(30)])).max(4),
  last: z.string().max(140).optional(),
  at: z.number().int().optional(),
});
export type Unit = z.infer<typeof unitBody>;

/** How the database keeps them. Older versions of the game only sent the devices. */
export type Stored = Device[] | { devices: Device[]; units: Unit[] } | null | undefined;
export const devicesOf = (s: Stored) => (Array.isArray(s) ? s : (s?.devices ?? null));
export const unitsOf = (s: Stored) => (Array.isArray(s) ? [] : (s?.units ?? []));

const ALWAYS_ON = ["FreshWay", "Fire", "Adonis"];
export function unitActions(u: Pick<Unit, "key" | "kind" | "state">): OrderAction[] {
  if (u.kind === "Problems") return ["fix"];
  if (u.state === "Switched off") return ["on"];
  return ALWAYS_ON.includes(u.key) ? ["restart"] : ["restart", "off"];
}
export const unitTone = (u: Pick<Unit, "state">) =>
  u.state === "Online" ? "good" : u.state === "Switched off" ? "bad" : "wait";

/** The devices that work through this server or sender. */
export const behindUnit = (u: Pick<Unit, "key" | "kind">, devices: Device[]) =>
  devices.filter((d) =>
    u.kind === "Sender" ? d.via === u.key : u.kind === "Server" && !!d.via && d.server === u.key,
  );
const RESULT =
  /^(All|Done|Wait|Shut|Failed|Off|Last|Fire|Keep|Exit|Gone|Backup|Lost|Ping \d{1,6})$/;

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
  units: z.array(unitBody).max(60).optional(),
});
export type SyncBody = z.infer<typeof syncBody>;

const slidesStamp = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

/** What a game sends about its slides: a saved deck, what is showing, or a question for news. */
export const slidesBody = z
  .object({
    place: z.number().int(),
    server: z.string().min(1).max(80),
    since: slidesStamp.optional(),
    put: z
      .object({
        id: z.string().regex(/^[\w-]{8,40}$/),
        name: z.string().max(200),
        by: z.string().max(40).optional(),
        updated: slidesStamp,
        gone: z.boolean().optional(),
        template: z.boolean().optional(),
        // An empty list from the game can arrive as an empty object.
        slides: z.preprocess(
          (v) => (Array.isArray(v) ? v : []),
          z.array(z.record(z.string(), z.unknown())).max(40),
        ),
      })
      .optional(),
    live: z
      .object({
        at: slidesStamp,
        place: z.number().int(),
        deck: z.string().max(40),
        slide: z.number().int().min(1).max(40),
        seconds: z.number().int().min(0).max(600),
        began: z.number().min(0),
        timer: z.number().min(0),
        left: z.number().min(0).optional(),
        total: z.number().min(0).optional(),
        where: z.literal("All"),
        by: z.string().max(40).optional(),
      })
      .optional(),
    sounds: z
      .object({
        at: slidesStamp,
        off: z.boolean(),
        list: z.preprocess(
          (v) => (Array.isArray(v) ? v : []),
          z
            .array(z.object({ id: z.string().regex(/^\d{5,18}$/), name: z.string().max(200) }))
            .max(50),
        ),
        // An empty table from the game arrives as an empty list.
        uses: z.preprocess(
          (v) => (Array.isArray(v) ? {} : v),
          z.record(
            z.enum(["Press", "Timer end", "Startup", "Turn off"]),
            z
              .string()
              .regex(/^\d{5,18}$/)
              .optional(),
          ),
        ),
      })
      .optional(),
  })
  .refine((b) => [b.since, b.put, b.live, b.sounds].filter((v) => v !== undefined).length === 1);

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
  Lost: "Its sender, server or receivers are off",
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
  const game = gameOf(o.place);
  const other = game && game.place !== FRESHWAY_PLACE_ID ? `${game.name} ` : "";
  if (!o.server_id) return `${verb} the network on all ${other}servers`;
  if (!o.target) return o.action === "fix" ? "Fixed problems on one server" : `${verb} one server`;
  const name = o.target_name ?? "a device";
  return o.target_kind === "group" || o.target_kind === "units"
    ? `${verb} all ${name.toLowerCase()}`
    : `${verb} ${name}`;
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
