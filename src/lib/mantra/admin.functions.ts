import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";

// Every function here calls a SECURITY DEFINER database function that re-checks
// platform admin status itself, so hiding the UI is never the only protection.

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError): never {
  if (error?.code === "PGRST202" || error?.code === "42883")
    throw new Error("Mantra database update pending: apply docs/database.sql through Lovable.");
  if (error?.message === "Not allowed") throw new Error("You don't have access to this page.");
  if (error?.code === "P0001" && error.message) throw new Error(error.message);
  throw new Error("That did not work. Try again.");
}

export type SiteRole = "admin" | "moderator" | "staff" | null;

export const getMe = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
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
  plan: "free" | "pro" | "ultra";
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
    const { data, error } = await context.supabase.rpc("mantra_admin_overview");
    if (error) fail(error);
    return data as AdminOverview;
  });

const search = z.object({ search: z.string().trim().max(80) });

export const adminUsers = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(search)
  .handler(async ({ context, data }) => {
    const { data: rows, error } = await context.supabase.rpc("mantra_admin_users", {
      p_search: data.search,
    });
    if (error) fail(error);
    return rows as AdminUser[];
  });

export const adminWorkspaces = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(search)
  .handler(async ({ context, data }) => {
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
    z.object({ workspaceId: z.string().uuid(), plan: z.enum(["free", "pro", "ultra"]) }),
  )
  .handler(async ({ context, data }) => {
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
    const { error } = await context.supabase.rpc("mantra_admin_set_site_role", {
      p_user: data.userId,
      p_role: data.role,
    });
    if (error) fail(error);
    return { ok: true };
  });
