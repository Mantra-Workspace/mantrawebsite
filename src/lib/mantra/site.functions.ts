import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { limit } from "./rate-limit.server";
import { anonClient } from "./service.server";
import {
  hasSiteCan,
  hasSiteRole,
  requireRole,
  requireSiteCan,
  requireSiteRole,
} from "./access.server";

// Site-wide features: plans, announcements, the web moderation queue and feature requests.
// Every write goes through a database rule or a SECURITY DEFINER function that checks the
// caller's site role again, so the page hiding a button is never the only protection.

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError, fallback = "That did not work. Try again."): never {
  const code = error?.code ?? "";
  if (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "PGRST202" ||
    code === "42883" ||
    code === "42703" ||
    code === "PGRST204"
  )
    throw new Error("Mantra database update pending: apply docs/database.sql.");
  if (error?.message === "Not allowed" || code === "42501")
    throw new Error("You don't have permission to do that.");
  if (code === "P0001" && error?.message) throw new Error(error.message);
  throw new Error(fallback);
}

// ---------------------------------------------------------------------------------- plans
/** A plan's id. free, pro and ultra always exist; admins can add custom plans. */
export type Plan = string;
export type PlanTier = "free" | "pro" | "ultra";
export interface PlanLimits {
  plan: Plan;
  name: string | null;
  price: string | null;
  /** What the plan costs in Robux, and where on Roblox people buy it. Null: not offered. */
  robux_price: number | null;
  robux_link: string | null;
  tagline: string | null;
  base_tier: PlanTier;
  is_public: boolean;
  sort: number;
  highlights: string[];
  max_workspaces: number | null;
  max_members: number | null;
  api_requests_per_day: number;
  custom_invite: boolean;
  auto_flag: boolean;
  auto_docs: boolean;
  custom_bot_token: boolean;
  feature_requests: boolean;
  session_reminders: boolean;
  slot_claims: boolean;
  leaderboard: boolean;
  custom_commands: boolean;
  quota_reports: boolean;
  appeals: boolean;
  player_history: boolean;
  max_custom_commands: number;
}

/** The on/off extras a plan can include, in the order they are shown everywhere. */
export const PLAN_FEATURES: { key: keyof PlanLimits; label: string; text: string }[] = [
  {
    key: "custom_invite",
    label: "Custom invite codes",
    text: "Pick your own invite code and link",
  },
  { key: "auto_flag", label: "Auto flag", text: "Flags scam links and mass bans for review" },
  { key: "auto_docs", label: "Live documents", text: "Documents that fill themselves in" },
  { key: "custom_bot_token", label: "Your own bot", text: "Run Mantra under your own bot name" },
  {
    key: "session_reminders",
    label: "Session reminders",
    text: "The bot pings people before a session starts",
  },
  {
    key: "slot_claims",
    label: "Claim slots in Discord",
    text: "Co-host and helper buttons on session posts",
  },
  {
    key: "leaderboard",
    label: "Activity leaderboard",
    text: "/leaderboard with the week's top staff",
  },
  {
    key: "custom_commands",
    label: "Custom commands",
    text: "Your own slash commands with set replies",
  },
  { key: "quota_reports", label: "Weekly quota report", text: "Posted to Discord every Monday" },
  { key: "appeals", label: "Appeals", text: "Punished players can ask for a review" },
  {
    key: "player_history",
    label: "Player history",
    text: "Look up every action on any player or Discord user",
  },
  { key: "feature_requests", label: "Feature requests", text: "Ask us to build something for you" },
];

/** Extras that come with a tier itself, not a switch on the plan row. */
export const TIER_EXTRAS: Record<PlanTier, { label: string; text: string }[]> = {
  free: [],
  pro: [
    { label: "Team insights", text: "Four-week trends, streaks and CSV export" },
    { label: "Quota tools in Discord", text: "/quota team and /quota remind" },
    { label: "Staff profiles", text: "/profile and /inactive in Discord" },
  ],
  ultra: [{ label: "Weekly recap", text: "/recap compares this week with last week" }],
};

const TIER_ORDER: Record<string, number> = { free: 0, pro: 1, ultra: 2 };

/** Display name for a plan, falling back to its id. */
export function planLabel(p: Pick<PlanLimits, "plan" | "name"> | null | undefined, id?: string) {
  const raw = p?.name || p?.plan || id || "free";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** The built-in plans, used for anything the database doesn't say (or can't be reached). */
const BUILT_IN: Record<PlanTier, Partial<PlanLimits>> = {
  free: {
    name: "Free",
    price: "$0",
    tagline: "Everything a small team needs to run a group.",
    max_workspaces: 5,
    max_members: 5,
    api_requests_per_day: 500,
  },
  pro: {
    name: "Pro",
    price: "$4.99",
    tagline: "For established groups with a bigger staff team.",
    max_workspaces: 15,
    max_members: 20,
    api_requests_per_day: 5000,
    custom_invite: true,
    auto_flag: true,
    auto_docs: true,
    custom_bot_token: true,
    session_reminders: true,
    slot_claims: true,
    leaderboard: true,
    appeals: true,
    player_history: true,
  },
  ultra: {
    name: "Ultra",
    price: "$8.99",
    tagline: "For the biggest communities on Roblox.",
    max_workspaces: null,
    max_members: null,
    api_requests_per_day: 50000,
    custom_invite: true,
    auto_flag: true,
    auto_docs: true,
    custom_bot_token: true,
    session_reminders: true,
    slot_claims: true,
    leaderboard: true,
    appeals: true,
    player_history: true,
    custom_commands: true,
    quota_reports: true,
    feature_requests: true,
    max_custom_commands: 25,
  },
};
/** Drops nulls and undefined so defaults show through for columns that don't exist yet. */
const present = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

function normalisePlan(row: Record<string, unknown>): PlanLimits {
  const r = row as Partial<PlanLimits> & { plan: string };
  const tier = (r.base_tier ?? (r.plan in TIER_ORDER ? r.plan : "free")) as PlanTier;
  const builtIn = r.plan in BUILT_IN ? BUILT_IN[r.plan as PlanTier] : {};
  return {
    api_requests_per_day: 0,
    custom_invite: false,
    auto_flag: false,
    auto_docs: false,
    custom_bot_token: false,
    feature_requests: false,
    session_reminders: false,
    slot_claims: false,
    leaderboard: false,
    custom_commands: false,
    quota_reports: false,
    appeals: false,
    player_history: false,
    max_custom_commands: 0,
    ...builtIn,
    ...present(r),
    // Limits can be null on purpose (unlimited), so take those straight from the row.
    max_workspaces:
      "max_workspaces" in r ? (r.max_workspaces ?? null) : (builtIn.max_workspaces ?? null),
    max_members: "max_members" in r ? (r.max_members ?? null) : (builtIn.max_members ?? null),
    plan: r.plan,
    name: r.name ?? builtIn.name ?? null,
    price: r.price ?? builtIn.price ?? null,
    robux_price: r.robux_price ?? null,
    robux_link: r.robux_link ?? null,
    tagline: r.tagline ?? builtIn.tagline ?? null,
    base_tier: tier,
    is_public: r.is_public ?? true,
    sort: r.sort ?? (TIER_ORDER[tier] ?? 0) * 10,
    highlights: r.highlights ?? [],
  };
}

/** Public: every plan with its limits, cheapest first. The pricing page and plan screens use it. */
export const getPlanLimits = createServerFn({ method: "GET" }).handler(async () => {
  const { data, error } = await anonClient().from("plan_limits").select("*");
  const dbRows = error || !data?.length ? [] : (data as Record<string, unknown>[]);
  // free, pro and ultra always exist, even if a row was removed by hand.
  const byId = new Map(dbRows.map((row) => [String(row["plan"]), row]));
  for (const plan of Object.keys(BUILT_IN) as PlanTier[]) {
    if (!byId.has(plan)) byId.set(plan, { plan });
  }
  return [...byId.values()]
    .map(normalisePlan)
    .sort((a, b) => a.sort - b.sort || a.plan.localeCompare(b.plan));
});

const nullableCount = z.number().int().min(0).max(100000).nullable();
const planId = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9-]{2,24}$/, "Use 2 to 24 letters, numbers or dashes for the plan id.");
const ROBLOX_LINK = /^https:\/\/(www\.)?roblox\.com\//;
const planValues = z
  .object({
    name: z.string().trim().min(1).max(40),
    price: z.string().trim().min(1).max(30),
    robux_price: z.number().int().min(1).max(10000000).nullable(),
    robux_link: z.string().trim().max(300).nullable(),
    tagline: z.string().trim().max(160).nullable(),
    base_tier: z.enum(["free", "pro", "ultra"]),
    is_public: z.boolean(),
    sort: z.number().int().min(-1000).max(1000),
    highlights: z.array(z.string().trim().min(1).max(120)).max(12),
    max_workspaces: nullableCount,
    max_members: nullableCount,
    api_requests_per_day: z.number().int().min(0).max(10000000),
    max_custom_commands: z.number().int().min(0).max(100),
    custom_invite: z.boolean(),
    auto_flag: z.boolean(),
    auto_docs: z.boolean(),
    custom_bot_token: z.boolean(),
    feature_requests: z.boolean(),
    session_reminders: z.boolean(),
    slot_claims: z.boolean(),
    leaderboard: z.boolean(),
    custom_commands: z.boolean(),
    quota_reports: z.boolean(),
    appeals: z.boolean(),
    player_history: z.boolean(),
  })
  .partial();

export const adminUpdatePlanLimits = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ plan: planId, values: planValues }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    if (data.values.robux_link && !ROBLOX_LINK.test(data.values.robux_link))
      throw new Error("The Roblox link has to start with https://www.roblox.com/");
    const builtIn = data.plan in TIER_ORDER;
    const values = { ...data.values, updated_at: new Date().toISOString() };
    // The three built-in plans keep their own tier, so the site's tiers can't be scrambled.
    if (builtIn) delete values.base_tier;
    const { error } = await context.supabase
      .from("plan_limits")
      .update(values)
      .eq("plan", data.plan);
    if (error) fail(error);
    // Older pages still read prices from site_settings.
    if (builtIn && data.values.price && data.plan !== "free") {
      await context.supabase
        .from("site_settings")
        .update({ [`${data.plan}_price`]: data.values.price })
        .eq("id", 1);
    }
    return { ok: true };
  });

/** Creates a custom plan, starting as a copy of the tier it is based on. */
export const adminCreatePlan = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      plan: planId,
      name: z.string().trim().min(1).max(40),
      base_tier: z.enum(["free", "pro", "ultra"]),
      is_public: z.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { data: base } = await context.supabase
      .from("plan_limits")
      .select("*")
      .eq("plan", data.base_tier)
      .maybeSingle();
    // The Robux price belongs to one plan, so a copy starts without it.
    const {
      robux_price: _r,
      robux_link: _l,
      ...copy
    } = normalisePlan((base as Record<string, unknown> | null) ?? { plan: data.base_tier });
    const row = {
      ...copy,
      plan: data.plan,
      name: data.name,
      base_tier: data.base_tier,
      is_public: data.is_public,
      sort: copy.sort + 5,
      price: data.is_public ? "Custom" : copy.price,
      tagline: data.is_public ? "A plan built around your group." : copy.tagline,
      updated_at: new Date().toISOString(),
    };
    const { error } = await context.supabase.from("plan_limits").insert(row);
    if (error) {
      if (error.code === "23505") throw new Error("A plan with that id already exists.");
      fail(error);
    }
    return { ok: true };
  });

/** Deletes a custom plan. Workspaces and accounts on it move back to Free. */
export const adminDeletePlan = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ plan: planId }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    if (data.plan in TIER_ORDER) throw new Error("Free, Pro and Ultra can't be deleted.");
    await context.supabase.from("workspaces").update({ plan: "free" }).eq("plan", data.plan);
    await context.supabase.from("profiles").update({ plan: "free" }).eq("plan", data.plan);
    const { error } = await context.supabase.from("plan_limits").delete().eq("plan", data.plan);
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
    await requireSiteCan(context.supabase, context.userId, "banners");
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
    await requireSiteCan(context.supabase, context.userId, "banners");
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
    await requireSiteCan(context.supabase, context.userId, "inquiries");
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
    await requireSiteCan(context.supabase, context.userId, "inquiries");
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
    if (!(await hasSiteCan(context.supabase, context.userId, "decide"))) {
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
    limit("report", 10, 60, context.userId);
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
    await requireSiteCan(context.supabase, context.userId, "decide");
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
