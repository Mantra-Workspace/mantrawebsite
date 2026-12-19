import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { hasSiteRole, isPlatformAdmin } from "./access.server";
import { serviceClient } from "./service.server";

// Every function here checks platform admin status itself. For Supabase-token sessions the
// database functions re-check it; for first-party cookie sessions (service-role client) the
// checks run here in code.

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError): never {
  if (error?.code === "PGRST202" || error?.code === "42883")
    throw new Error("Mantra database update pending: apply docs/database.sql through Lovable.");
  if (error?.message === "Not allowed") throw new Error("You don't have access to this page.");
  if (error?.code === "P0001" && error.message) throw new Error(error.message);
  throw new Error("That did not work. Try again.");
}

function notAdmin(): never {
  throw new Error("You don't have access to this page.");
}

export type SiteRole = "admin" | "moderator" | "staff" | null;

async function cookieSiteRole(
  db: Parameters<typeof isPlatformAdmin>[0],
  userId: string,
): Promise<SiteRole> {
  const { data: admin } = await db
    .from("platform_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (admin) return "admin";
  const { data: staff } = await db
    .from("site_staff")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();
  const role = (staff as { role?: string } | null)?.role;
  return role === "moderator" || role === "staff" ? role : null;
}

export const getMe = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    if (context.session === "cookie") {
      const role = await cookieSiteRole(context.supabase, context.userId);
      return { userId: context.userId, isAdmin: role === "admin", siteRole: role };
    }
    const { data, error } = await context.supabase.rpc("mantra_site_role");
    const role = (error ? null : (data as SiteRole)) ?? null;
    return { userId: context.userId, isAdmin: role === "admin", siteRole: role };
  });

export type AdminOverview = {
  users: number;
  workspaces: number;
  verified: number;
  bots: number;
  activity_minutes_7d: number;
  admins: number;
  open_tickets: number;
  mod_cases_7d: number;
  open_flags: number;
  pending_requests: number;
};
export type AdminUser = {
  id: string;
  plan?: string;
  display_name: string | null;
  avatar_url: string | null;
  roblox_username: string | null;
  providers: string[];
  created_at: string;
  last_sign_in_at: string | null;
  site_role: SiteRole;
};
export type AdminWorkspace = {
  id: string;
  name: string;
  plan: string;
  roblox_group_name: string | null;
  owner_name: string | null;
  members: number;
  bot_connected_at: string | null;
  created_at: string;
  suspended_at: string | null;
  member_limit_override: number | null;
};

export const adminOverview = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    if (context.session === "cookie") {
      if (!(await cookieSiteRole(context.supabase, context.userId))) notAdmin();
      const db = context.supabase;
      const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
      const [
        usersRes,
        wsRes,
        verRes,
        botsRes,
        logsRes,
        adminsRes,
        ticketsRes,
        modsRes,
        flagsRes,
        reqRes,
      ] = await Promise.all([
        db.auth.admin.listUsers({ page: 1, perPage: 1 }),
        db.from("workspaces").select("id", { count: "exact", head: true }),
        db.from("verified_accounts").select("discord_id", { count: "exact", head: true }),
        db
          .from("workspaces")
          .select("id", { count: "exact", head: true })
          .not("bot_connected_at", "is", null),
        db.from("activity_logs").select("minutes").gte("started_at", weekAgo).limit(100000),
        db.from("platform_admins").select("user_id", { count: "exact", head: true }),
        db
          .from("support_tickets")
          .select("id", { count: "exact", head: true })
          .neq("status", "closed"),
        db
          .from("mod_cases")
          .select("id", { count: "exact", head: true })
          .gte("created_at", weekAgo),
        db
          .from("flags")
          .select("id", { count: "exact", head: true })
          .eq("status", "open")
          .eq("scope", "site"),
        db
          .from("feature_requests")
          .select("id", { count: "exact", head: true })
          .eq("status", "submitted"),
      ]);
      const minutes = ((logsRes.data ?? []) as { minutes: number }[]).reduce(
        (sum, row) => sum + (row.minutes ?? 0),
        0,
      );
      return {
        users:
          (usersRes.data as { total?: number; users?: unknown[] } | null)?.total ??
          (usersRes.data as { users?: unknown[] } | null)?.users?.length ??
          0,
        workspaces: wsRes.count ?? 0,
        verified: verRes.count ?? 0,
        bots: botsRes.count ?? 0,
        activity_minutes_7d: minutes,
        admins: adminsRes.count ?? 0,
        open_tickets: ticketsRes.count ?? 0,
        mod_cases_7d: modsRes.count ?? 0,
        open_flags: flagsRes.count ?? 0,
        pending_requests: reqRes.count ?? 0,
      } satisfies AdminOverview;
    }
    const { data, error } = await context.supabase.rpc("mantra_admin_overview");
    if (error) fail(error);
    return data as AdminOverview;
  });

const search = z.object({ search: z.string().trim().max(80) });

export const adminUsers = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(search)
  .handler(async ({ context, data }) => {
    if (context.session === "cookie") {
      if (!(await hasSiteRole(context.supabase, context.userId, "moderator")))
        notAdmin();
      const db = context.supabase;
      const searchText = data.search.toLowerCase();
      const [usersRes, profilesRes, adminsRes, staffRes] = await Promise.all([
        db.auth.admin.listUsers({ page: 1, perPage: 1000 }),
        db.from("profiles").select("*"),
        db.from("platform_admins").select("user_id"),
        db.from("site_staff").select("user_id, role"),
      ]);
      const profiles = new Map(
        (
          (profilesRes.data ?? []) as {
            id: string;
            display_name: string | null;
            avatar_url: string | null;
            roblox_username: string | null;
          }[]
        ).map((p) => [p.id, p]),
      );
      const admins = new Set(
        ((adminsRes.data ?? []) as { user_id: string }[]).map((a) => a.user_id),
      );
      const staff = new Map(
        ((staffRes.data ?? []) as { user_id: string; role: "moderator" | "staff" }[]).map((s) => [
          s.user_id,
          s.role,
        ]),
      );
      const users = (usersRes.data?.users ?? []) as {
        id: string;
        created_at: string;
        last_sign_in_at?: string | null;
        user_metadata?: Record<string, unknown>;
      }[];
      const rows: AdminUser[] = users
        // Accounts merged into another one at sign-in are empty leftovers: no name, no
        // provider, nothing they own. They showed up as "Unnamed", so leave them out.
        .filter((u) => !(u.user_metadata ?? {})["merged_into"])
        .map((u) => {
          const p = profiles.get(u.id);
          const m = u.user_metadata ?? {};
          const providers: string[] = [];
          if (m["discord_id"]) providers.push("discord");
          if (m["roblox_id"]) providers.push("roblox");
          const siteRole: SiteRole = admins.has(u.id) ? "admin" : (staff.get(u.id) ?? null);
          return {
            id: u.id,
            display_name:
              p?.display_name ??
              [m["full_name"], m["discord_name"], m["roblox_username"], m["roblox_name"]].find(
                (v): v is string => typeof v === "string" && v.trim() !== "",
              ) ??
              null,
            avatar_url: p?.avatar_url ?? (m["avatar_url"] as string | undefined) ?? null,
            roblox_username: p?.roblox_username ?? null,
            plan: (p as { plan?: AdminUser["plan"] } | undefined)?.plan ?? "free",
            providers,
            created_at: u.created_at,
            last_sign_in_at: u.last_sign_in_at ?? null,
            site_role: siteRole,
          };
        })
        .filter(
          (u) =>
            !searchText ||
            (u.display_name ?? "").toLowerCase().includes(searchText) ||
            (u.roblox_username ?? "").toLowerCase().includes(searchText) ||
            u.id === data.search,
        )
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
        .slice(0, 200);
      return rows;
    }
    const { data: rows, error } = await context.supabase.rpc("mantra_admin_users", {
      p_search: data.search,
    });
    if (error) fail(error);
    const list = (rows ?? []) as AdminUser[];
    // The database function does not return the account plan yet, so read it from profiles.
    const { data: planRows } = list.length
      ? await context.supabase
          .from("profiles")
          .select("id, plan")
          .in(
            "id",
            list.map((u) => u.id),
          )
      : { data: [] };
    const plans = new Map(
      ((planRows ?? []) as { id: string; plan?: string | null }[]).map((row) => [
        row.id,
        row.plan,
      ]),
    );
    return list.map((u) => ({ ...u, plan: plans.get(u.id) ?? u.plan ?? "free" }));
  });

export const adminWorkspaces = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(search)
  .handler(async ({ context, data }) => {
    if (context.session === "cookie") {
      if (!(await hasSiteRole(context.supabase, context.userId, "moderator")))
        notAdmin();
      const db = context.supabase;
      const searchText = data.search.toLowerCase();
      const [wsRes, profilesRes] = await Promise.all([
        db
          .from("workspaces")
          .select(
            "id, name, plan, roblox_group_name, owner_id, bot_connected_at, created_at, suspended_at, member_limit_override",
          )
          .order("created_at", { ascending: false })
          .limit(200),
        db.from("profiles").select("id, display_name"),
      ]);
      const names = new Map(
        ((profilesRes.data ?? []) as { id: string; display_name: string | null }[]).map((p) => [
          p.id,
          p.display_name,
        ]),
      );
      const wsRows = (wsRes.data ?? []) as {
        id: string;
        name: string;
        plan: string;
        roblox_group_name: string | null;
        owner_id: string;
        bot_connected_at: string | null;
        created_at: string;
        suspended_at: string | null;
        member_limit_override: number | null;
      }[];
      const counts = await Promise.all(
        wsRows.map((w) =>
          db
            .from("workspace_members")
            .select("user_id", { count: "exact", head: true })
            .eq("workspace_id", w.id),
        ),
      );
      const rows: AdminWorkspace[] = wsRows
        .map((w, i) => ({
          id: w.id,
          name: w.name,
          plan: w.plan,
          roblox_group_name: w.roblox_group_name,
          owner_name: names.get(w.owner_id) ?? null,
          members: counts[i]?.count ?? 0,
          bot_connected_at: w.bot_connected_at,
          created_at: w.created_at,
          suspended_at: w.suspended_at,
          member_limit_override: w.member_limit_override,
        }))
        .filter((w) => !searchText || w.name.toLowerCase().includes(searchText))
        .slice(0, 200);
      return rows;
    }
    const { data: rows, error } = await context.supabase.rpc("mantra_admin_workspaces", {
      p_search: data.search,
    });
    if (error) fail(error);
    return rows as AdminWorkspace[];
  });

export const adminSetAdmin = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userId: z.string().uuid(), admin: z.boolean() }))
  .handler(async ({ context, data }) => {
    if (context.session === "cookie") {
      if (!(await isPlatformAdmin(context.supabase, context.userId))) notAdmin();
      if (data.userId === context.userId && !data.admin) {
        throw new Error("You cannot remove your own admin access");
      }
      if (data.admin) {
        const { error } = await context.supabase
          .from("platform_admins")
          .upsert(
            { user_id: data.userId, added_by: context.userId },
            { onConflict: "user_id", ignoreDuplicates: true },
          );
        if (error) fail(error);
      } else {
        const { error } = await context.supabase
          .from("platform_admins")
          .delete()
          .eq("user_id", data.userId);
        if (error) fail(error);
      }
      return { ok: true };
    }
    const { error } = await context.supabase.rpc("mantra_admin_set_admin", {
      p_user: data.userId,
      p_admin: data.admin,
    });
    if (error) fail(error);
    return { ok: true };
  });

export const adminSetPlan = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ workspaceId: z.string().uuid(), plan: z.string().regex(/^[a-z0-9-]{2,24}$/) }),
  )
  .handler(async ({ context, data }) => {
    if (context.session === "cookie") {
      if (!(await isPlatformAdmin(context.supabase, context.userId))) notAdmin();
      const { error } = await context.supabase
        .from("workspaces")
        .update({ plan: data.plan })
        .eq("id", data.workspaceId);
      if (error) fail(error);
      return { ok: true };
    }
    const { error } = await context.supabase.rpc("mantra_admin_set_plan", {
      p_workspace: data.workspaceId,
      p_plan: data.plan,
    });
    if (error) fail(error);
    return { ok: true };
  });

export const adminDeleteWorkspace = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    if (context.session === "cookie") {
      if (!(await isPlatformAdmin(context.supabase, context.userId))) notAdmin();
      const { error } = await context.supabase
        .from("workspaces")
        .delete()
        .eq("id", data.workspaceId);
      if (error) fail(error);
      return { ok: true };
    }
    const { error } = await context.supabase.rpc("mantra_admin_delete_workspace", {
      p_workspace: data.workspaceId,
    });
    if (error) fail(error);
    return { ok: true };
  });

export const adminSetSiteRole = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      userId: z.string().uuid(),
      role: z.enum(["admin", "moderator", "staff", "none"]),
    }),
  )
  .handler(async ({ context, data }) => {
    if (context.session === "cookie") {
      if (!(await isPlatformAdmin(context.supabase, context.userId))) notAdmin();
      if (data.userId === context.userId && data.role !== "admin") {
        throw new Error("You cannot change your own role");
      }
      const db = context.supabase;
      if (data.role === "admin") {
        const { error } = await db
          .from("platform_admins")
          .upsert(
            { user_id: data.userId, added_by: context.userId },
            { onConflict: "user_id", ignoreDuplicates: true },
          );
        if (error) fail(error);
        await db.from("site_staff").delete().eq("user_id", data.userId);
      } else if (data.role === "moderator" || data.role === "staff") {
        await db.from("platform_admins").delete().eq("user_id", data.userId);
        const { error } = await db
          .from("site_staff")
          .upsert(
            { user_id: data.userId, role: data.role, added_by: context.userId },
            { onConflict: "user_id" },
          );
        if (error) fail(error);
      } else {
        await db.from("platform_admins").delete().eq("user_id", data.userId);
        await db.from("site_staff").delete().eq("user_id", data.userId);
      }
      return { ok: true };
    }
    const { error } = await context.supabase.rpc("mantra_admin_set_site_role", {
      p_user: data.userId,
      p_role: data.role,
    });
    if (error) fail(error);
    return { ok: true };
  });

/** Sets a person's plan. Every workspace they own follows it; new ones start on it. */
export const adminSetAccountPlan = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({ userId: z.string().uuid(), plan: z.string().regex(/^[a-z0-9-]{2,24}$/) }),
  )
  .handler(async ({ context, data }) => {
    if (!(await isPlatformAdmin(context.supabase, context.userId))) notAdmin();
    const db = serviceClient();
    const { data: planRow } = await db
      .from("plan_limits")
      .select("plan")
      .eq("plan", data.plan)
      .maybeSingle();
    if (!planRow) throw new Error("That plan does not exist anymore.");
    // Make sure the account has a profile row, then save its plan.
    const { error } = await db
      .from("profiles")
      .upsert({ id: data.userId, plan: data.plan }, { onConflict: "id" });
    if (error) fail(error);
    const { error: wsError } = await db
      .from("workspaces")
      .update({ plan: data.plan })
      .eq("owner_id", data.userId);
    if (wsError) fail(wsError);
    return { ok: true };
  });
