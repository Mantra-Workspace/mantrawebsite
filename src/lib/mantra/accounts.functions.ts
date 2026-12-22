import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requireSiteCan, requireSiteRole, siteRanksOf, siteRoleOf } from "./access.server";
import type { SiteRank } from "./site-ranks";
import {
  ACCOUNT_MOD_KEY,
  activeSuspension,
  applyAction,
  readModeration,
  type AccountLogEntry,
  type Suspension,
} from "./account-mod";
import { serviceClient } from "./service.server";

// Moderating Mantra accounts from the admin portal. Moderators and admins can look at an
// account, warn it, suspend it and lift a suspension. Only admins see emails or delete accounts.

export type AccountDetail = {
  id: string;
  name: string;
  avatar_url: string | null;
  email: string | null;
  roblox: string | null;
  discord: string | null;
  plan: string;
  created_at: string;
  last_sign_in_at: string | null;
  site_ranks: SiteRank[];
  suspension: Suspension | null;
  log: (AccountLogEntry & { by_name: string })[];
  owns: { id: string; name: string; plan: string; suspended_at: string | null }[];
  joined: { id: string; name: string; role: string }[];
  tickets: { id: string; number: number; subject: string; status: string; created_at: string }[];
};

type Meta = Record<string, unknown>;
const text = (...values: unknown[]) =>
  values.find((v): v is string => typeof v === "string" && v.trim() !== "") ?? null;

async function loadAccount(userId: string) {
  const { data, error } = await serviceClient().auth.admin.getUserById(userId);
  if (error || !data.user) throw new Error("That account doesn't exist anymore.");
  return data.user;
}

/** Nobody can moderate themselves or someone on the Mantra team. */
async function requireTarget(actorId: string, userId: string) {
  if (actorId === userId) throw new Error("You can't do this to your own account.");
  if (await siteRoleOf(serviceClient(), userId))
    throw new Error("This person is on the Mantra team. An admin has to remove their role first.");
}

export const adminAccount = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userId: z.string().uuid() }))
  .handler(async ({ context, data }): Promise<AccountDetail> => {
    await requireSiteRole(context.supabase, context.userId, "moderator");
    const db = serviceClient();
    const [user, viewer, ranks, profile, owned, member, tickets] = await Promise.all([
      loadAccount(data.userId),
      siteRoleOf(db, context.userId),
      siteRanksOf(db, data.userId),
      db.from("profiles").select("*").eq("id", data.userId).maybeSingle(),
      db.from("workspaces").select("id, name, plan, suspended_at").eq("owner_id", data.userId),
      db.from("workspace_members").select("workspace_id, role").eq("user_id", data.userId),
      db
        .from("support_tickets")
        .select("id, number, subject, status, created_at")
        .eq("user_id", data.userId)
        .order("created_at", { ascending: false })
        .limit(5),
    ]);
    if (profile.error || owned.error || member.error || tickets.error)
      throw new Error("The account could not be loaded. Try again.");
    const meta = (user.user_metadata ?? {}) as Meta;
    const p = (profile.data ?? {}) as Meta;
    const mod = readModeration(user.app_metadata);

    const owns = (owned.data ?? []) as AccountDetail["owns"];
    const ownedIds = new Set(owns.map((w) => w.id));
    const memberships = ((member.data ?? []) as { workspace_id: string; role: string }[]).filter(
      (m) => !ownedIds.has(m.workspace_id),
    );
    const staffIds = [...new Set(mod.log.map((e) => e.by).filter(Boolean))];
    const [names, staff] = await Promise.all([
      memberships.length
        ? db
            .from("workspaces")
            .select("id, name")
            .in(
              "id",
              memberships.map((m) => m.workspace_id),
            )
        : { data: [] },
      staffIds.length
        ? db.from("profiles").select("id, display_name").in("id", staffIds)
        : { data: [] },
    ]);
    const wsName = new Map(
      ((names.data ?? []) as { id: string; name: string }[]).map((w) => [w.id, w.name]),
    );
    const staffName = new Map(
      ((staff.data ?? []) as { id: string; display_name: string | null }[]).map((s) => [
        s.id,
        s.display_name,
      ]),
    );
    return {
      id: user.id,
      name:
        text(p["display_name"], meta["full_name"], meta["discord_name"], meta["roblox_username"]) ??
        "No name yet",
      avatar_url: text(p["avatar_url"], meta["avatar_url"]),
      email: viewer === "admin" ? (user.email ?? null) : null,
      roblox: text(p["roblox_username"], meta["roblox_username"]),
      discord: text(meta["discord_name"]),
      plan: text(p["plan"]) ?? "free",
      created_at: user.created_at,
      last_sign_in_at: user.last_sign_in_at ?? null,
      site_ranks: ranks,
      suspension: activeSuspension(mod),
      log: mod.log.map((e) => ({ ...e, by_name: staffName.get(e.by) ?? "Mantra team" })),
      owns,
      joined: memberships.map((m) => ({
        id: m.workspace_id,
        name: wsName.get(m.workspace_id) ?? "Deleted workspace",
        role: m.role,
      })),
      tickets: (tickets.data ?? []) as AccountDetail["tickets"],
    };
  });

export const adminModerateAccount = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      userId: z.string().uuid(),
      kind: z.enum(["warn", "suspend", "restore"]),
      reason: z.string().trim().min(3, "Say why, so they understand.").max(160),
      /** Suspensions only. Leave out for one without an end date. */
      days: z.number().int().min(1).max(365).nullable().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteCan(
      context.supabase,
      context.userId,
      // Junior Moderators can warn, but not suspend.
      data.kind === "warn" ? "look" : "decide",
    );
    await requireTarget(context.userId, data.userId);
    const db = serviceClient();
    const user = await loadAccount(data.userId);
    const current = readModeration(user.app_metadata);
    if (data.kind === "restore" && !activeSuspension(current))
      throw new Error("This account isn't suspended.");
    const next = applyAction(current, {
      kind: data.kind,
      reason: data.reason,
      by: context.userId,
      days: data.days ?? null,
    });
    const { error } = await db.auth.admin.updateUserById(data.userId, {
      app_metadata: { ...(user.app_metadata ?? {}), [ACCOUNT_MOD_KEY]: next },
      // Email logins refresh with Supabase directly, so block them there as well.
      ...(data.kind === "suspend"
        ? { ban_duration: data.days ? `${data.days * 24}h` : "876000h" }
        : data.kind === "restore"
          ? { ban_duration: "none" }
          : {}),
    });
    if (error) throw new Error("That didn't save. Try again.");
    const told = await db.from("notifications").insert({
      user_id: data.userId,
      kind: "account",
      style: data.kind === "restore" ? "success" : "warning",
      sender: "Mantra",
      title:
        data.kind === "warn"
          ? "You got a warning from the Mantra team"
          : data.kind === "suspend"
            ? "Your Mantra account was suspended"
            : "Your Mantra account is active again",
      body: data.reason,
      link: "/support?topic=account",
    });
    return { ok: true, notified: !told.error };
  });

/** Deletes the login and everything tied to it. Their workspaces have to go first. */
export const adminDeleteAccount = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userId: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    await requireTarget(context.userId, data.userId);
    const db = serviceClient();
    const { data: owned, error: ownedError } = await db
      .from("workspaces")
      .select("name")
      .eq("owner_id", data.userId);
    if (ownedError) throw new Error("That didn't work. Try again.");
    const list = (owned ?? []) as { name: string }[];
    if (list.length)
      throw new Error(
        `They still own ${list.map((w) => w.name).join(", ")}. Delete or hand over ${list.length === 1 ? "it" : "those"} first.`,
      );
    const { error } = await db.auth.admin.deleteUser(data.userId);
    if (error) throw new Error("The account could not be deleted. Try again.");
    return { ok: true };
  });
