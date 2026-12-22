import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requireSiteCan, siteRankOf } from "./access.server";
import { serviceClient } from "./service.server";
import { canSetRank, RANK_KEYS, rankFromRow, siteRankInfo, type SiteRank } from "./site-ranks";

// The Team ranks page: who is on the Mantra team and what rank they have. Leads manage the ranks
// below their own on their team, admins manage everyone. Emails are never sent to this page.

export type RankedPerson = {
  id: string;
  name: string;
  roblox: string | null;
  avatar_url: string | null;
  rank: SiteRank | null;
};
type Profile = {
  id: string;
  display_name: string | null;
  roblox_username: string | null;
  avatar_url: string | null;
};
type StaffRow = { user_id: string; role: string; rank?: string | null };
const PROFILE = "id, display_name, roblox_username, avatar_url";

const person = (id: string, p: Profile | undefined, rank: SiteRank | null): RankedPerson => ({
  id,
  name: p?.display_name || p?.roblox_username || "No name yet",
  roblox: p?.roblox_username ?? null,
  avatar_url: p?.avatar_url ?? null,
  rank,
});

export const listRankedTeam = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteCan(context.supabase, context.userId, "ranks");
    const db = context.supabase;
    const [admins, staff] = await Promise.all([
      db.from("platform_admins").select("user_id"),
      db.from("site_staff").select("*"),
    ]);
    if (admins.error || staff.error) throw new Error("The team could not be loaded. Try again.");
    const ranks = new Map<string, SiteRank>();
    for (const s of (staff.data ?? []) as StaffRow[]) {
      const rank = rankFromRow(s);
      if (rank) ranks.set(s.user_id, rank);
    }
    for (const a of (admins.data ?? []) as { user_id: string }[]) ranks.set(a.user_id, "admin");
    const { data: profiles, error } = await db
      .from("profiles")
      .select(PROFILE)
      .in("id", [...ranks.keys()]);
    if (error) throw new Error("The team could not be loaded. Try again.");
    const byId = new Map(((profiles ?? []) as Profile[]).map((p) => [p.id, p]));
    return [...ranks].map(([id, rank]) => person(id, byId.get(id), rank));
  });

/** People to add to the team, by name or Roblox username. */
export const findForTeam = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ search: z.string().trim().min(2).max(40) }))
  .handler(async ({ context, data }) => {
    await requireSiteCan(context.supabase, context.userId, "ranks");
    const db = context.supabase;
    const like = `%${data.search.replace(/^@/, "").replace(/[\\%_]/g, "\\$&")}%`;
    const [a, b] = await Promise.all([
      db.from("profiles").select(PROFILE).ilike("display_name", like).limit(8),
      db.from("profiles").select(PROFILE).ilike("roblox_username", like).limit(8),
    ]);
    if (a.error || b.error) throw new Error("The search didn't work. Try again.");
    const found = new Map(
      [...((a.data ?? []) as Profile[]), ...((b.data ?? []) as Profile[])].map((p) => [p.id, p]),
    );
    const list = [...found.values()].slice(0, 8);
    return Promise.all(list.map(async (p) => person(p.id, p, await siteRankOf(db, p.id))));
  });

export const setSiteRank = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userId: z.string().uuid(), rank: z.enum(RANK_KEYS).nullable() }))
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    if (data.userId === context.userId) throw new Error("You can't change your own rank.");
    const [by, from] = await Promise.all([
      siteRankOf(db, context.userId),
      siteRankOf(db, data.userId),
    ]);
    if (!canSetRank(by, from, data.rank))
      throw new Error("You can only change ranks below your own. Ask an admin for this one.");
    if (from === data.rank) return { ok: true };
    const { data: account, error: gone } = await serviceClient().auth.admin.getUserById(
      data.userId,
    );
    if (gone || !account.user) throw new Error("That account doesn't exist anymore.");

    const failed = (error: { code?: string } | null) => {
      if (error) throw new Error("The rank could not be saved. Try again.");
    };
    if (data.rank === "admin") {
      failed(
        (
          await db
            .from("platform_admins")
            .upsert(
              { user_id: data.userId, added_by: context.userId },
              { onConflict: "user_id", ignoreDuplicates: true },
            )
        ).error,
      );
      failed((await db.from("site_staff").delete().eq("user_id", data.userId)).error);
    } else {
      if (data.rank) {
        const { role } = siteRankInfo(data.rank);
        const row = { user_id: data.userId, role, added_by: context.userId };
        const saved = await db
          .from("site_staff")
          .upsert({ ...row, rank: data.rank }, { onConflict: "user_id" });
        if (["PGRST204", "42703"].includes(saved.error?.code ?? "")) {
          // Before the v13 update there is only plain Staff and Moderator.
          if (data.rank !== role)
            throw new Error("Mantra database update pending: apply docs/database.sql.");
          failed((await db.from("site_staff").upsert(row, { onConflict: "user_id" })).error);
        } else failed(saved.error);
      } else failed((await db.from("site_staff").delete().eq("user_id", data.userId)).error);
      failed((await db.from("platform_admins").delete().eq("user_id", data.userId)).error);
    }
    // Good to know, but the rank counts even if the message doesn't arrive.
    await db.from("notifications").insert({
      user_id: data.userId,
      kind: "account",
      style: "info",
      sender: "Mantra",
      title: data.rank
        ? `Your Mantra team rank is now ${siteRankInfo(data.rank).label}`
        : "You're no longer on the Mantra team",
      body: data.rank ? siteRankInfo(data.rank).text : null,
      link: data.rank ? "/admin" : "/dashboard",
    });
    return { ok: true };
  });
