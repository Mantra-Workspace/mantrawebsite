import { POINTS_PER_MESSAGE, POINTS_PER_MINUTE } from "./points";
import type { QuotaMode } from "./types";

// Reading game time and messages, shared by insights, promotion suggestions and staff of the week.

export const DAY = 86400000;
const PAGE = 1000;
const MAX_ROWS = 20000;

type Db = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from: (table: string) => any;
};
type Page = PromiseLike<{ data: unknown; error: { message?: string } | null }>;

/** Reads every row in pages, because the database returns at most 1,000 at a time. */
export async function readAll<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error("Activity could not be loaded. Try again.");
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export interface GameRow {
  roblox_user_id: number;
  roblox_username: string;
  started_at: string;
  minutes: number;
}
export interface MessageRow {
  discord_id: string;
  roblox_user_id: number | null;
  roblox_username: string | null;
  day: string;
  messages: number;
}

/** Game time and messages since a moment, following what the workspace counts. */
export async function loadActivity(db: Db, workspaceId: string, mode: QuotaMode, since: string) {
  const [logs, messages] = await Promise.all([
    mode === "discord"
      ? ([] as GameRow[])
      : readAll<GameRow>((from, to) =>
          db
            .from("activity_logs")
            .select("roblox_user_id, roblox_username, started_at, minutes")
            .eq("workspace_id", workspaceId)
            .gte("started_at", since)
            .order("started_at", { ascending: true })
            .range(from, to),
        ),
    mode === "game"
      ? ([] as MessageRow[])
      : readAll<MessageRow>((from, to) =>
          db
            .from("message_activity")
            .select("discord_id, roblox_user_id, roblox_username, day, messages")
            .eq("workspace_id", workspaceId)
            .gte("day", since.slice(0, 10))
            .order("day", { ascending: true })
            .range(from, to),
        ),
  ]);
  return { logs, messages };
}

/** Points per person per 7 days, oldest first. `end` is where the last week stops. */
export async function weeklyPoints(
  db: Db,
  workspaceId: string,
  mode: QuotaMode,
  weeks: number,
  end: number,
): Promise<Map<string, number[]>> {
  const start = end - weeks * 7 * DAY;
  const { logs, messages } = await loadActivity(
    db,
    workspaceId,
    mode,
    new Date(start).toISOString(),
  );
  const out = new Map<string, number[]>();
  const add = (key: string, at: number, points: number) => {
    if (at < start || at >= end) return;
    const list = out.get(key) ?? Array<number>(weeks).fill(0);
    const i = Math.floor((at - start) / (7 * DAY));
    list[i] = (list[i] ?? 0) + points;
    out.set(key, list);
  };
  for (const l of logs)
    add(`r${l.roblox_user_id}`, Date.parse(l.started_at), l.minutes * POINTS_PER_MINUTE);
  for (const m of messages)
    add(
      m.roblox_user_id ? `r${m.roblox_user_id}` : `d${m.discord_id}`,
      Date.parse(`${m.day}T12:00:00Z`),
      m.messages * POINTS_PER_MESSAGE,
    );
  return out;
}
