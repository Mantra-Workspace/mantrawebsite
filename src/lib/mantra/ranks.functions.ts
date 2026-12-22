import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requireSiteCan, siteRanksOf } from "./access.server";
import { serviceClient } from "./service.server";
import {
  canChangeRank,
  RANK_KEYS,
  rankNames,
  ranksFromRow,
  siteRankInfo,
  widestRole,
  type SiteRank,
  type StaffRow,
} from "./site-ranks";

// The Team ranks page: who is on the Mantra team and what ranks they have.
// A person can have several ranks, and a rank any number of people. Leads manage the ranks
// below their own on their team, admins manage everyone. Emails are never sent to this page.

export type RankedPerson = {
  id: string;
  name: string;
  roblox: string | null;
  avatar_url: string | null;
  ranks: SiteRank[];
};
type Profile = {
  id: string;
  display_name: string | null;
  roblox_username: string | null;
  avatar_url: string | null;
};
const PROFILE = "id, display_name, roblox_username, avatar_url";

const person = (id: string, p: Profile | undefined, ranks: SiteRank[]): RankedPerson => ({
  id,
  name: p?.display_name || p?.roblox_username || "No name yet",
  roblox: p?.roblox_username ?? null,
  avatar_url: p?.avatar_url ?? null,
  ranks,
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
    const ranks = new Map<string, SiteRank[]>();
    for (const s of (staff.data ?? []) as (StaffRow & { user_id: string })[])
      ranks.set(s.user_id, ranksFromRow(s));
    for (const a of (admins.data ?? []) as { user_id: string }[])
      ranks.set(a.user_id, [...(ranks.get(a.user_id) ?? []), "admin"]);
    const { data: profiles, error } = await db
      .from("profiles")
      .select(PROFILE)
      .in("id", [...ranks.keys()]);
    if (error) throw new Error("The team could not be loaded. Try again.");
    const byId = new Map(((profiles ?? []) as Profile[]).map((p) => [p.id, p]));
    return [...ranks]
      .map(([id, list]) => person(id, byId.get(id), list))
      .sort((a, b) => a.name.localeCompare(b.name));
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
    return Promise.all(list.map(async (p) => person(p.id, p, await siteRanksOf(db, p.id))));
  });

/** Gives someone one rank, or takes one away. Their other ranks stay. */
export const setSiteRank = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userId: z.string().uuid(), rank: z.enum(RANK_KEYS), on: z.boolean() }))
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    const { userId, rank, on } = data;
    if (userId === context.userId) throw new Error("You can't change your own ranks.");
    const [mine, before] = await Promise.all([
      siteRanksOf(db, context.userId),
      siteRanksOf(db, userId),
    ]);
    if (!canChangeRank(mine, before, rank))
      throw new Error("You can only change ranks below your own. Ask an admin for this one.");
    if (before.includes(rank) === on) return { ok: true };
    if (on) {
      const { data: account, error } = await serviceClient().auth.admin.getUserById(userId);
      if (error || !account.user) throw new Error("That account doesn't exist anymore.");
    }
    const after = RANK_KEYS.filter((r) => (r === rank ? on : before.includes(r)));

    const failed = (error: { code?: string } | null) => {
      if (error) throw new Error("The rank could not be saved. Try again.");
    };
    if (rank === "admin") {
      const admins = db.from("platform_admins");
      failed(
        on
          ? (
              await admins.upsert(
                { user_id: userId, added_by: context.userId },
                { onConflict: "user_id", ignoreDuplicates: true },
              )
            ).error
          : (await admins.delete().eq("user_id", userId)).error,
      );
    } else {
      // Admin lives in its own table; the rest is one row per person.
      const ranks = after.filter((r) => r !== "admin");
      const role = widestRole(ranks);
      if (role) {
        const row = { user_id: userId, role, added_by: context.userId };
        const saved = await db
          .from("site_staff")
          .upsert({ ...row, ranks }, { onConflict: "user_id" });
        if (["PGRST204", "42703"].includes(saved.error?.code ?? "")) {
          // Before the v14 update a person is either plain Staff or plain Moderator.
          if (ranks.length > 1 || ranks[0] !== role)
            throw new Error("Mantra database update pending: apply docs/database.sql.");
          failed((await db.from("site_staff").upsert(row, { onConflict: "user_id" })).error);
        } else failed(saved.error);
      } else failed((await db.from("site_staff").delete().eq("user_id", userId)).error);
    }
    // Good to know, but the rank counts even if the message doesn't arrive.
    const { label, text } = siteRankInfo(rank);
    await db.from("notifications").insert({
      user_id: userId,
      kind: "account",
      style: "info",
      sender: "Mantra",
      title: on
        ? `You're now ${label} on the Mantra team`
        : after.length
          ? `You're no longer ${label} on the Mantra team`
          : "You're no longer on the Mantra team",
      body: on ? text : after.length ? `You still have ${rankNames(after)}.` : null,
      link: after.length ? "/admin" : "/dashboard",
    });
    return { ok: true };
  });
