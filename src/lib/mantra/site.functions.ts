import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { anonClient } from "./service.server";
import { hasSiteRole, requireRole, requireSiteRole } from "./access.server";

// Site-wide features: plans, announcements, the web moderation queue and feature requests.
// Every write goes through a database rule or a SECURITY DEFINER function that checks the
// caller's site role again, so the page hiding a button is never the only protection.

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError, fallback = "That did not work. Try again."): never {
  const code = error?.code ?? "";
  if (code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42883")
    throw new Error("Mantra database update pending: apply docs/database.sql.");
  if (error?.message === "Not allowed" || code === "42501")
    throw new Error("You don't have permission to do that.");
  if (code === "P0001" && error?.message) throw new Error(error.message);
  throw new Error(fallback);
}

// ---------------------------------------------------------------------------------- plans
export type Plan = "free" | "pro" | "ultra";
export interface PlanLimits {
  plan: Plan;
  max_workspaces: number | null;
  max_members: number | null;
  api_requests_per_day: number;
  custom_invite: boolean;
  auto_flag: boolean;
  auto_docs: boolean;
  custom_bot_token: boolean;
  feature_requests: boolean;
}

/** Public: what each plan includes. Used by the pricing section and plan screens. */
export const getPlanLimits = createServerFn({ method: "GET" }).handler(async () => {
  const { data, error } = await anonClient().from("plan_limits").select("*");
  if (error) return [] as PlanLimits[];
  const order: Plan[] = ["free", "pro", "ultra"];
  return (data as PlanLimits[]).sort((a, b) => order.indexOf(a.plan) - order.indexOf(b.plan));
});

const nullableCount = z.number().int().min(0).max(100000).nullable();
export const adminUpdatePlanLimits = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      plan: z.enum(["free", "pro", "ultra"]),
      values: z
        .object({
          max_workspaces: nullableCount,
          max_members: nullableCount,
          api_requests_per_day: z.number().int().min(0).max(10000000),
          custom_invite: z.boolean(),
          auto_flag: z.boolean(),
          auto_docs: z.boolean(),
          custom_bot_token: z.boolean(),
          feature_requests: z.boolean(),
        })
        .partial(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { error } = await context.supabase.rpc("mantra_admin_update_plan_limits", {
      p_plan: data.plan,
      p: data.values,
    });
    if (error) fail(error);
    return { ok: true };
  });

export const adminSetWorkspaceLimit = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userId: z.string().uuid(), limit: nullableCount }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { error } = await context.supabase.rpc("mantra_admin_set_workspace_limit", {
      p_user: data.userId,
      p_limit: data.limit,
    });
    if (error) fail(error);
    return { ok: true };
  });

export const adminSetMemberLimit = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), limit: nullableCount }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { error } = await context.supabase.rpc("mantra_admin_set_member_limit", {
      p_workspace: data.workspaceId,
      p_limit: data.limit,
    });
    if (error) fail(error);
    return { ok: true };
  });

// --------------------------------------------------------------------- site announcements
export interface SiteAnnouncement {
  id: string;
  title: string;
  body: string;
  tone: "info" | "warning" | "success";
  active: boolean;
  created_at: string;
}

/** Public: active site-wide notices (shown on the dashboard). */
export const getSiteAnnouncements = createServerFn({ method: "GET" }).handler(async () => {
  const { data } = await anonClient()
    .from("site_announcements")
    .select("id, title, body, tone, active, created_at")
    .eq("active", true)
    .order("created_at", { ascending: false })
    .limit(3);
  return (data ?? []) as SiteAnnouncement[];
});

export const adminListSiteAnnouncements = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { data, error } = await context.supabase
      .from("site_announcements")
      .select("id, title, body, tone, active, created_at")
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) fail(error);
    return data as SiteAnnouncement[];
  });

export const adminSaveSiteAnnouncement = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid().optional(),
      title: z.string().trim().min(2).max(120).optional(),
      body: z.string().trim().max(1000).optional(),
      tone: z.enum(["info", "warning", "success"]).optional(),
      active: z.boolean().optional(),
      remove: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const q = context.supabase.from("site_announcements");
    const { id, remove, ...values } = data;
    const { error } =
      remove && id
        ? await q.delete().eq("id", id)
        : id
          ? await q.update(values).eq("id", id)
          : await q.insert({
              title: values.title ?? "Update",
              body: values.body ?? "",
              tone: values.tone ?? "info",
            });
    if (error) fail(error);
    return { ok: true };
  });

// ------------------------------------------------------------------ plan inquiries
export interface PlanInquiry {
  id: string;
  name: string;
  email: string;
  group_name: string | null;
  plan: "pro" | "ultra";
  message: string;
  status: "new" | "replied" | "closed";
  created_at: string;
}

export const adminListPlanInquiries = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { data, error } = await context.supabase
      .from("plan_inquiries")
      .select("id, name, email, group_name, plan, message, status, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) {
      const code = error.code ?? "";
      if (code === "42P01" || code === "PGRST205")
        throw new Error("Mantra database update pending: apply docs/database.sql.");
      fail(error);
    }
    return (data ?? []) as PlanInquiry[];
  });

export const adminUpdatePlanInquiry = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid(),
      status: z.enum(["new", "replied", "closed"]),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { error } = await context.supabase
      .from("plan_inquiries")
      .update({ status: data.status })
      .eq("id", data.id);
    if (error) fail(error);
    return { ok: true };
  });

// ----------------------------------------------------------------------- web moderation
export interface Flag {
  id: string;
  number: number;
  workspace_id: string | null;
  scope: "workspace" | "site";
  source: "auto" | "report";
  kind: string;
  target_id: string | null;
  target_label: string;
  reason: string;
  severity: "low" | "medium" | "high";
  status: "open" | "resolved" | "dismissed";
  resolution_note: string | null;
  created_at: string;
  resolved_at: string | null;
}

export const listFlags = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      scope: z.enum(["site", "workspace"]),
      workspaceId: z.string().uuid().optional(),
      status: z.enum(["open", "resolved", "dismissed", "all"]),
    }),
  )
  .handler(async ({ context, data }) => {
    if (data.scope === "site") await requireSiteRole(context.supabase, context.userId, "moderator");
    else if (!data.workspaceId) throw new Error("Pick a workspace.");
    else if (!(await hasSiteRole(context.supabase, context.userId, "moderator")))
      await requireRole(context.supabase, data.workspaceId, context.userId, "manager");
    let q = context.supabase
      .from("flags")
      .select("*")
      .eq("scope", data.scope)
      .order("created_at", { ascending: false })
      .limit(300);
    if (data.workspaceId) q = q.eq("workspace_id", data.workspaceId);
    if (data.status !== "all") q = q.eq("status", data.status);
    const { data: rows, error } = await q;
    if (error) fail(error);
    return rows as Flag[];
  });

export const reviewFlag = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid(),
      status: z.enum(["open", "resolved", "dismissed"]),
      note: z.string().trim().max(1000).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { data: flag } = await context.supabase
      .from("flags")
      .select("scope, workspace_id")
      .eq("id", data.id)
      .maybeSingle();
    if (!flag) throw new Error("Flag not found.");
    const f = flag as { scope: string; workspace_id: string | null };
    if (!(await hasSiteRole(context.supabase, context.userId, "moderator"))) {
      if (f.scope !== "workspace" || !f.workspace_id)
        throw new Error("You don't have access to this page.");
      await requireRole(context.supabase, f.workspace_id, context.userId, "manager");
    }
    const { error } = await context.supabase
      .from("flags")
      .update({
        status: data.status,
        resolution_note: data.note ?? null,
        resolved_by: data.status === "open" ? null : context.userId,
        resolved_at: data.status === "open" ? null : new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) fail(error);
    return { ok: true };
  });

/** Anyone signed in can report a workspace or a user to Mantra moderators. */
export const reportToMantra = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      kind: z.enum(["workspace", "user"]),
      targetId: z.string().max(100).optional(),
      targetLabel: z.string().trim().min(2).max(120),
      reason: z.string().trim().min(5).max(1000),
    }),
  )
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.from("flags").insert({
      scope: "site",
      source: "report",
      kind: data.kind,
      target_id: data.targetId ?? null,
      target_label: data.targetLabel,
      reason: data.reason,
      reported_by: context.userId,
    });
    if (error) fail(error);
    return { ok: true };
  });

export const suspendWorkspace = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      workspaceId: z.string().uuid(),
      suspend: z.boolean(),
      reason: z.string().trim().max(500).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "moderator");
    const { error } = await context.supabase.rpc("mantra_mod_suspend_workspace", {
      p_workspace: data.workspaceId,
      p_suspend: data.suspend,
      p_reason: data.reason ?? null,
    });
    if (error) fail(error);
    return { ok: true };
  });

// ----------------------------------------------------------------------- feature requests
export interface FeatureRequest {
  id: string;
  number: number;
  workspace_id: string;
  title: string;
  details: string;
  kind: "website" | "bot";
  status: "submitted" | "approved" | "declined" | "building" | "shipped";
  admin_note: string | null;
  created_at: string;
  updated_at: string;
  workspace?: { name: string } | null;
}

export const listFeatureRequests = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid().optional() }))
  .handler(async ({ context, data }) => {
    if (data.workspaceId) {
      if (!(await hasSiteRole(context.supabase, context.userId, "staff")))
        await requireRole(context.supabase, data.workspaceId, context.userId, "staff");
    } else await requireSiteRole(context.supabase, context.userId, "staff");
    let q = context.supabase
      .from("feature_requests")
      .select("*, workspace:workspaces(name)")
      .order("created_at", { ascending: false })
      .limit(200);
    if (data.workspaceId) q = q.eq("workspace_id", data.workspaceId);
    const { data: rows, error } = await q;
    if (error) fail(error);
    return rows as FeatureRequest[];
  });

export const submitFeatureRequest = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      workspaceId: z.string().uuid(),
      title: z.string().trim().min(3).max(120),
      details: z.string().trim().min(10, "Tell us a bit more (10+ characters).").max(4000),
      kind: z.enum(["website", "bot"]),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.workspaceId, context.userId, "admin");
    const { data: ws } = await context.supabase
      .from("workspaces")
      .select("plan")
      .eq("id", data.workspaceId)
      .maybeSingle();
    const { data: limits } = await context.supabase
      .from("plan_limits")
      .select("feature_requests")
      .eq("plan", (ws as { plan?: string } | null)?.plan ?? "free")
      .maybeSingle();
    if (!(limits as { feature_requests?: boolean } | null)?.feature_requests)
      throw new Error("Feature requests are part of Ultra.");
    const { error } = await context.supabase.from("feature_requests").insert({
      workspace_id: data.workspaceId,
      title: data.title,
      details: data.details,
      kind: data.kind,
    });
    if (error) {
      if (error.code === "42501") throw new Error("Feature requests are part of Ultra.");
      fail(error);
    }
    return { ok: true };
  });

export const reviewFeatureRequest = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id: z.string().uuid(),
      status: z.enum(["submitted", "approved", "declined", "building", "shipped"]),
      note: z.string().trim().max(1000).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { error } = await context.supabase
      .from("feature_requests")
      .update({
        status: data.status,
        admin_note: data.note ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
    if (error) fail(error);
    return { ok: true };
  });
