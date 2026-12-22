import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requirePerm } from "./access.server";
import { POINTS_PER_MESSAGE, POINTS_PER_MINUTE } from "./points";
import type { QuotaMode, StaffMember } from "./types";

// Team insights (Pro and Ultra): the last four weeks of activity, compared week by week.

const DAY = 86400000;
const WEEKS = 4;
const PAGE = 1000;
const MAX_ROWS = 20000;

export interface InsightPerson {
  key: string;
  name: string;
  rank: string | null;
  onLeave: boolean;
  /** Points per week, oldest first. The last one is the current 7 days. */
  weeks: number[];
  /** Weeks in a row the goal was met, counting back from now. */
  streak: number;
  messages: number;
  minutes: number;
}

export interface Insights {
  locked: boolean;
  quota: number;
  mode: QuotaMode;
  weekTotals: number[];
  /** Points by weekday, Sunday first. */
  weekdays: number[];
  people: InsightPerson[];
}

type Page = PromiseLike<{ data: unknown; error: { message?: string } | null }>;

/** Reads every row in pages, because the database returns at most 1,000 at a time. */
async function readAll<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error("Insights could not be loaded. Try again.");
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

export const getInsights = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ context, data }): Promise<Insights> => {
    await requirePerm(context.supabase, data.id, context.userId, "records");
    const { data: wsRow } = await context.supabase
      .from("workspaces")
      .select("plan, quota_mode, quota_points")
      .eq("id", data.id)
      .maybeSingle();
    const ws = (wsRow ?? {}) as { plan?: string; quota_mode?: QuotaMode; quota_points?: number };
    const plan = ws.plan ?? "free";
    const mode = ws.quota_mode ?? "game";
    const quota = ws.quota_points ?? 0;
    const { data: planRow } = await context.supabase
      .from("plan_limits")
      .select("base_tier")
      .eq("plan", plan)
      .maybeSingle();
    const tier = (planRow as { base_tier?: string } | null)?.base_tier ?? plan;
    if (tier !== "pro" && tier !== "ultra")
      return { locked: true, quota, mode, weekTotals: [], weekdays: [], people: [] };

    const now = Date.now();
    const start = now - WEEKS * 7 * DAY;
    const since = new Date(start).toISOString();
    const [logs, messages, staff] = await Promise.all([
      mode === "discord"
        ? []
        : readAll<{
            roblox_user_id: number;
            roblox_username: string;
            started_at: string;
            minutes: number;
          }>((from, to) =>
            context.supabase
              .from("activity_logs")
              .select("roblox_user_id, roblox_username, started_at, minutes")
              .eq("workspace_id", data.id)
              .gte("started_at", since)
              .order("started_at", { ascending: true })
              .range(from, to),
          ),
      mode === "game"
        ? []
        : readAll<{
            discord_id: string;
            roblox_user_id: number | null;
            roblox_username: string | null;
            day: string;
            messages: number;
          }>((from, to) =>
            context.supabase
              .from("message_activity")
              .select("discord_id, roblox_user_id, roblox_username, day, messages")
              .eq("workspace_id", data.id)
              .gte("day", since.slice(0, 10))
              .order("day", { ascending: true })
              .range(from, to),
          ),
      readAll<StaffMember>((from, to) =>
        context.supabase
          .from("staff_members")
          .select("*")
          .eq("workspace_id", data.id)
          .order("id", { ascending: true })
          .range(from, to),
      ),
    ]);

    const people = new Map<string, InsightPerson>();
    const person = (key: string, name: string) => {
      const found = people.get(key);
      if (found) return found;
      const made: InsightPerson = {
        key,
        name,
        rank: null,
        onLeave: false,
        weeks: Array<number>(WEEKS).fill(0),
        streak: 0,
        messages: 0,
        minutes: 0,
      };
      people.set(key, made);
      return made;
    };
    for (const s of staff) {
      if (s.status === "inactive") continue;
      const p = person(
        s.roblox_user_id ? `r${s.roblox_user_id}` : `d${s.discord_id ?? s.id}`,
        s.display_name || s.roblox_username,
      );
      p.rank = s.rank_name;
      p.onLeave = s.status === "loa";
    }

    const weekTotals = Array<number>(WEEKS).fill(0);
    const weekdays = Array<number>(7).fill(0);
    const add = (p: InsightPerson, at: number, points: number) => {
      const week = Math.min(WEEKS - 1, Math.max(0, Math.floor((at - start) / (7 * DAY))));
      const day = new Date(at).getUTCDay();
      p.weeks[week] = (p.weeks[week] ?? 0) + points;
      weekTotals[week] = (weekTotals[week] ?? 0) + points;
      weekdays[day] = (weekdays[day] ?? 0) + points;
    };
    for (const l of logs) {
      const p = person(`r${l.roblox_user_id}`, l.roblox_username);
      p.minutes += l.minutes;
      add(p, Date.parse(l.started_at), l.minutes * POINTS_PER_MINUTE);
    }
    for (const m of messages) {
      const p = person(
        m.roblox_user_id ? `r${m.roblox_user_id}` : `d${m.discord_id}`,
        m.roblox_username ?? "Not verified",
      );
      p.messages += m.messages;
      add(p, Date.parse(`${m.day}T12:00:00Z`), m.messages * POINTS_PER_MESSAGE);
    }
    for (const p of people.values()) {
      if (quota <= 0) continue;
      for (let i = WEEKS - 1; i >= 0 && (p.weeks[i] ?? 0) >= quota; i--) p.streak += 1;
    }
    const thisWeek = (p: InsightPerson) => p.weeks[WEEKS - 1] ?? 0;
    return {
      locked: false,
      quota,
      mode,
      weekTotals,
      weekdays,
      people: [...people.values()].sort(
        (a, b) => thisWeek(b) - thisWeek(a) || a.name.localeCompare(b.name),
      ),
    };
  });
