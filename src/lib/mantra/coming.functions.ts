import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { memberPerms, requirePerm } from "./access.server";
import type { GamePlace, PlaceKind } from "./games.functions";
import { fail, nameOf } from "./people.server";

// One list of what's coming up: sessions, your tasks, polls that close, people going on leave, and
// anything the team wants to tell everyone about.

const id = z.string().uuid();
const DAY = 86400000;
export type ComingKind = "session" | "task" | "poll" | "leave" | "news";
export interface ComingItem {
  id: string;
  kind: ComingKind;
  title: string;
  text: string;
  /** Empty means "soon". */
  at: string | null;
  allDay: boolean;
  /** The page it lives on. */
  to: string | null;
  /** You host it, signed up for it, or have to do it. */
  mine: boolean;
  /** The game to join, once it's about to start. */
  joinPlace: number | null;
}

// Session types are the workspace's own words, so go by what's in the name.
const gameFor = (kind: string): PlaceKind =>
  /train/i.test(kind)
    ? "training"
    : /interview|application|tryout/i.test(kind)
      ? "application"
      : "main";

export const comingUp = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    const { role, perms } = await memberPerms(db, data.id, context.userId);
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    const today = iso(now).slice(0, 10);
    const [sessions, tasks, polls, leave, news, places] = await Promise.all([
      db
        .from("sessions")
        .select("*")
        .eq("workspace_id", data.id)
        .in("status", ["scheduled", "live"])
        .gte("starts_at", iso(now - 3 * 3600000))
        .lte("starts_at", iso(now + 30 * DAY))
        .order("starts_at")
        .limit(50),
      db
        .from("staff_tasks")
        .select("id, title, due_at, status")
        .eq("workspace_id", data.id)
        .eq("assignee_id", context.userId)
        .in("status", ["open", "returned"])
        .limit(50),
      db
        .from("wall_posts")
        .select("id, content, poll_closes_at")
        .eq("workspace_id", data.id)
        .gte("poll_closes_at", iso(now))
        .limit(20),
      db
        .from("notices")
        .select("*")
        .eq("workspace_id", data.id)
        .eq("status", "approved")
        .gte("starts_on", today)
        .lte("starts_on", iso(now + 30 * DAY).slice(0, 10))
        .limit(50),
      db.from("coming_up").select("*").eq("workspace_id", data.id).order("at").limit(100),
      db.from("game_places").select("place_id, kind").eq("workspace_id", data.id),
    ]);
    if (sessions.error) fail(sessions.error, "What's coming up could not be loaded.");
    const placeOf = new Map(
      ((places.data ?? []) as unknown as { place_id: number; kind: GamePlace["kind"] }[]).map(
        (p) => [p.kind, Number(p.place_id)],
      ),
    );
    const rows = <T>(r: { data: unknown }) => (r.data ?? []) as T[];
    const items: ComingItem[] = [];
    for (const s of rows<{
      id: string;
      title: string;
      kind: string;
      starts_at: string;
      duration_minutes: number;
      status: string;
      host_name: string | null;
      host_user_id?: string | null;
      slots?: { user_id: string | null }[] | null;
    }>(sessions)) {
      const start = Date.parse(s.starts_at);
      if (start + s.duration_minutes * 60000 < now) continue;
      const free = (s.slots ?? []).filter((x) => !x.user_id).length;
      const soon = s.status === "live" || start - now < 30 * 60000;
      items.push({
        id: s.id,
        kind: "session",
        title: s.title,
        text: [
          s.host_name ? `Hosted by ${s.host_name}` : "No host yet",
          ...(free ? [`${free} open ${free === 1 ? "slot" : "slots"}`] : []),
        ].join(", "),
        at: new Date(start).toISOString(),
        allDay: false,
        to: "sessions",
        mine:
          s.host_user_id === context.userId ||
          (s.slots ?? []).some((x) => x.user_id === context.userId),
        joinPlace: soon ? (placeOf.get(gameFor(s.kind)) ?? placeOf.get("main") ?? null) : null,
      });
    }
    for (const t of rows<{ id: string; title: string; due_at: string | null; status: string }>(
      tasks,
    ))
      if (t.due_at)
        items.push({
          id: t.id,
          kind: "task",
          title: t.title,
          text: Date.parse(t.due_at) < now ? "Your task is late" : "Your task is due",
          at: new Date(t.due_at).toISOString(),
          allDay: true,
          to: "tasks",
          mine: true,
          joinPlace: null,
        });
    for (const p of rows<{ id: string; content: string; poll_closes_at: string }>(polls))
      items.push({
        id: p.id,
        kind: "poll",
        title: p.content.slice(0, 80),
        text: "The poll closes",
        at: new Date(p.poll_closes_at).toISOString(),
        allDay: false,
        to: "wall",
        mine: false,
        joinPlace: null,
      });
    for (const n of rows<{
      id: string;
      member_name: string;
      starts_on: string;
      ends_on: string;
      created_by: string | null;
    }>(leave)) {
      const mine = n.created_by === context.userId;
      if (!mine && !perms.leave_review) continue;
      items.push({
        id: n.id,
        kind: "leave",
        title: mine ? "Your time off starts" : `${n.member_name} is away`,
        text: `Until ${new Date(`${n.ends_on}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}`,
        at: `${n.starts_on}T12:00:00.000Z`,
        allDay: true,
        to: "notices",
        mine,
        joinPlace: null,
      });
    }
    for (const n of rows<{
      id: string;
      title: string;
      body: string | null;
      at: string | null;
      all_day: boolean;
    }>(news)) {
      if (n.at && Date.parse(n.at) < now - (n.all_day ? DAY : 3600000)) continue;
      items.push({
        id: n.id,
        kind: "news",
        title: n.title,
        text: n.body ?? "",
        at: n.at ? new Date(n.at).toISOString() : null,
        allDay: n.all_day,
        to: null,
        mine: false,
        joinPlace: null,
      });
    }
    items.sort((a, b) => (a.at ?? "9999").localeCompare(b.at ?? "9999"));
    return { items, canAdd: perms.announce };
  });

export const saveComing = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      itemId: id.optional(),
      title: z.string().trim().min(1).max(80),
      body: z.string().trim().max(300),
      at: z.string().datetime({ offset: true }).nullable(),
      allDay: z.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "announce");
    const values = {
      title: data.title,
      body: data.body || null,
      at: data.at,
      all_day: data.allDay,
    };
    const t = context.supabase.from("coming_up");
    const { error } = data.itemId
      ? await t.update(values).eq("id", data.itemId).eq("workspace_id", data.id)
      : await t.insert({
          ...values,
          workspace_id: data.id,
          created_by: context.userId,
          created_by_name: nameOf(context),
        });
    if (error) fail(error, "That could not be saved.");
    return { ok: true };
  });

export const deleteComing = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, itemId: id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "announce");
    const { error } = await context.supabase
      .from("coming_up")
      .delete()
      .eq("id", data.itemId)
      .eq("workspace_id", data.id);
    if (error) fail(error, "That could not be deleted.");
    return { ok: true };
  });
