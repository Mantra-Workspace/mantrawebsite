import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requirePerm, requireRole } from "./access.server";
import { DAY, weeklyPoints } from "./activity.server";
import { fail, loadPeople, nameOf, tell, type Db } from "./people.server";
import type { QuotaMode } from "./types";
import { lastWeek } from "./week";

// Polls on the team wall, and staff of the week.

const id = z.string().uuid();

export const createPoll = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      question: z.string().trim().min(3).max(300),
      options: z.array(z.string().trim().min(1).max(80)).min(2).max(10),
      days: z.number().int().min(0).max(30),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "wall");
    if (new Set(data.options.map((o) => o.toLowerCase())).size !== data.options.length)
      throw new Error("Two answers are the same.");
    const { error } = await context.supabase.from("wall_posts").insert({
      workspace_id: data.id,
      author_id: context.userId,
      author_name: nameOf(context),
      content: data.question,
      pinned: false,
      poll_options: data.options,
      poll_closes_at: data.days ? new Date(Date.now() + data.days * DAY).toISOString() : null,
    });
    if (error) fail(error, "The poll could not be posted.");
    return { ok: true };
  });

export interface PollResult {
  counts: number[];
  mine: number | null;
}

/** Votes per answer. Only totals: nobody sees who picked what. */
export const pollResults = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }): Promise<Record<string, PollResult>> => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const out: Record<string, PollResult> = {};
    for (let from = 0; from < 20000; from += 1000) {
      const { data: rows, error } = await context.supabase
        .from("poll_votes")
        .select("post_id, user_id, choice")
        .eq("workspace_id", data.id)
        .order("created_at")
        .range(from, from + 999);
      // Before the database update there are no polls either.
      if (error) return out;
      const votes = rows as unknown as { post_id: string; user_id: string; choice: number }[];
      for (const v of votes) {
        const r = (out[v.post_id] ??= { counts: [], mine: null });
        r.counts[v.choice] = (r.counts[v.choice] ?? 0) + 1;
        if (v.user_id === context.userId) r.mine = v.choice;
      }
      if (votes.length < 1000) break;
    }
    for (const r of Object.values(out)) r.counts = Array.from(r.counts, (n) => n ?? 0);
    return out;
  });

export const votePoll = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, postId: id, choice: z.number().int().min(0).max(9).nullable() }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const db = context.supabase;
    const { data: post } = await db
      .from("wall_posts")
      .select("*")
      .eq("id", data.postId)
      .eq("workspace_id", data.id)
      .maybeSingle();
    const p = post as unknown as {
      poll_options?: string[] | null;
      poll_closes_at?: string | null;
    } | null;
    if (!p?.poll_options) throw new Error("That poll is gone.");
    if (p.poll_closes_at && Date.parse(p.poll_closes_at) < Date.now())
      throw new Error("This poll is closed.");
    if (data.choice === null) {
      await db.from("poll_votes").delete().eq("post_id", data.postId).eq("user_id", context.userId);
      return { ok: true };
    }
    if (data.choice >= p.poll_options.length) throw new Error("That answer is gone.");
    const { error } = await db.from("poll_votes").upsert(
      {
        post_id: data.postId,
        workspace_id: data.id,
        user_id: context.userId,
        choice: data.choice,
      },
      { onConflict: "post_id,user_id" },
    );
    if (error) fail(error, "Your vote didn't count. Try again.");
    return { ok: true };
  });

// ------------------------------------------------------------------ staff of the week
interface WeekRow {
  workspace_id: string;
  week: string;
  person: string;
  name: string;
  points: number;
  note: string | null;
  picked_by_name: string | null;
  post_id: string | null;
}

async function ranking(db: Db, ws: string, mode: QuotaMode, end: number) {
  const [points, people] = await Promise.all([weeklyPoints(db, ws, mode, 1, end), loadPeople(ws)]);
  return people
    .filter((p) => p.status === "active")
    .map((p) => ({
      person: p,
      points: p.keys.reduce((n, k) => n + (points.get(k)?.[0] ?? 0), 0),
    }))
    .sort((a, b) => b.points - a.points || a.person.name.localeCompare(b.person.name));
}

const postText = (name: string, points: number, note: string | null) =>
  [
    `Staff of the week: ${name}!`,
    note || (points > 0 ? `${points.toLocaleString("en-US")} points last week. Great work.` : ""),
  ]
    .filter(Boolean)
    .join("\n");

async function toDiscord(db: Db, ws: string, week: string) {
  await db
    .from("bot_jobs")
    .insert({ workspace_id: ws, kind: "staff_of_week", payload: { week }, status: "pending" });
}

/** Last week's winner. The first visit after a week ends picks them and posts it on the wall. */
export const staffOfWeek = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const db = context.supabase;
    const { data: wsRow } = await db.from("workspaces").select("*").eq("id", data.id).maybeSingle();
    const ws = (wsRow ?? {}) as {
      staff_week_enabled?: boolean;
      quota_mode?: QuotaMode;
      announce_channel_id?: string | null;
    };
    const { week, end } = lastWeek();
    const off = { enabled: false, week, winner: null, avatar: null };
    if (!ws.staff_week_enabled) return off;
    const find = async () => {
      const { data: r, error } = await db
        .from("staff_of_week")
        .select("*")
        .eq("workspace_id", data.id)
        .eq("week", week)
        .maybeSingle();
      return { row: r as unknown as WeekRow | null, error };
    };
    const found = await find();
    if (found.error) return off;
    let row = found.row;
    if (!row) {
      const top = (await ranking(db, data.id, ws.quota_mode ?? "game", end))[0];
      if (!top || top.points <= 0) return { ...off, enabled: true };
      // Two people can open the wall at once: the table takes one winner a week, and only the
      // one who saved it posts.
      const { error } = await db.from("staff_of_week").insert({
        workspace_id: data.id,
        week,
        person: top.person.key,
        name: top.person.name,
        points: top.points,
        note: null,
        picked_by_name: null,
        post_id: null,
      });
      if (!error) {
        await postOnWall(db, data.id, week, top.person.name, top.points, null);
        await tell(
          top.person.userId,
          data.id,
          "You're staff of the week!",
          "You had the most points last week.",
          `/w/${data.id}/wall`,
        );
        if (ws.announce_channel_id) await toDiscord(db, data.id, week);
      }
      row = (await find()).row;
    }
    const person = row
      ? (await loadPeople(data.id)).find((p) => p.keys.includes(row.person))
      : undefined;
    return {
      enabled: true,
      week,
      winner: row
        ? { name: row.name, points: row.points, note: row.note, pickedBy: row.picked_by_name }
        : null,
      avatar: person?.avatar ?? null,
    };
  });

async function postOnWall(
  db: Db,
  ws: string,
  week: string,
  name: string,
  points: number,
  note: string | null,
) {
  const { data: post } = await db
    .from("wall_posts")
    .insert({
      workspace_id: ws,
      author_id: null,
      author_name: "Mantra",
      content: postText(name, points, note),
      pinned: false,
    })
    .select("id")
    .single();
  const postId = (post as unknown as { id: string } | null)?.id ?? null;
  await db
    .from("staff_of_week")
    .update({ post_id: postId })
    .eq("workspace_id", ws)
    .eq("week", week);
}

export const setStaffOfWeek = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, enabled: z.boolean() }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const { error } = await context.supabase
      .from("workspaces")
      .update({ staff_week_enabled: data.enabled })
      .eq("id", data.id);
    if (error) fail(error, "That could not be saved.");
    return { ok: true };
  });

/** Last week's points, for the admin picking somebody else. */
export const weekRanking = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const { data: ws } = await context.supabase
      .from("workspaces")
      .select("quota_mode")
      .eq("id", data.id)
      .maybeSingle();
    const mode = (ws as { quota_mode?: QuotaMode } | null)?.quota_mode ?? "game";
    return (await ranking(context.supabase, data.id, mode, lastWeek().end)).map((r) => ({
      key: r.person.key,
      name: r.person.name,
      rank: r.person.rank,
      points: r.points,
    }));
  });

/** An admin picks somebody else. The wall post changes with it, and Discord gets a new one. */
export const pickStaffOfWeek = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, person: z.string().max(60), note: z.string().trim().max(300) }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const db = context.supabase;
    const { data: wsRow } = await db.from("workspaces").select("*").eq("id", data.id).maybeSingle();
    const ws = (wsRow ?? {}) as {
      quota_mode?: QuotaMode;
      staff_week_enabled?: boolean;
      announce_channel_id?: string | null;
    };
    if (!ws.staff_week_enabled) throw new Error("Switch staff of the week on first.");
    const { week, end } = lastWeek();
    const pick = (await ranking(db, data.id, ws.quota_mode ?? "game", end)).find(
      (r) => r.person.key === data.person,
    );
    if (!pick) throw new Error("That person isn't on the team any more.");
    const { data: before } = await db
      .from("staff_of_week")
      .select("*")
      .eq("workspace_id", data.id)
      .eq("week", week)
      .maybeSingle();
    const old = before as unknown as WeekRow | null;
    const { error } = await db.from("staff_of_week").upsert(
      {
        workspace_id: data.id,
        week,
        person: pick.person.key,
        name: pick.person.name,
        points: pick.points,
        note: data.note || null,
        picked_by_name: nameOf(context),
        post_id: old?.post_id ?? null,
      },
      { onConflict: "workspace_id,week" },
    );
    if (error) fail(error, "That could not be saved.");
    const text = postText(pick.person.name, pick.points, data.note || null);
    const changed = old?.post_id
      ? await db.from("wall_posts").update({ content: text }).eq("id", old.post_id).select("id")
      : null;
    if (!(changed?.data as unknown[] | undefined)?.length)
      await postOnWall(db, data.id, week, pick.person.name, pick.points, data.note || null);
    if (old?.person !== pick.person.key)
      await tell(
        pick.person.userId,
        data.id,
        "You're staff of the week!",
        data.note || `${nameOf(context)} picked you.`,
        `/w/${data.id}/wall`,
      );
    if (ws.announce_channel_id) await toDiscord(db, data.id, week);
    return { ok: true, discord: !!ws.announce_channel_id };
  });
