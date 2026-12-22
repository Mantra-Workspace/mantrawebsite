import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireMantraAuth, requireMantraAuthAllowSuspended } from "../mantra-auth.server";
import { supabasePublishableKey, supabaseUrl } from "./public-env.server";
import { isPushEndpoint } from "./safe-url";
import { hasSiteRole, requireSiteCan, requireSiteRole } from "./access.server";
import { anonClient, serviceClient } from "./service.server";

// Site-wide controls run by the Mantra team: maintenance mode, switches, prices, the official
// Mantra workspace, the team page, legal pages and everyone's inbox.
// Reads that are public use the anonymous client. Every write checks the caller's site role
// in code first and then uses the service client, so it works for every kind of login.

type PgError = { code?: string; message?: string } | null;
function fail(error: PgError, fallback = "That did not work. Try again."): never {
  const code = error?.code ?? "";
  if (code === "42P01" || code === "PGRST205" || code === "42703" || code === "PGRST204")
    throw new Error("Mantra database update pending: run docs/database.sql in Supabase.");
  throw new Error(fallback);
}

// ------------------------------------------------------------------------ site config
export interface SiteConfig {
  maintenance_mode: boolean;
  maintenance_message: string;
  signups_enabled: boolean;
  workspace_creation_enabled: boolean;
  pro_price: string;
  ultra_price: string;
  official_workspace_id: string | null;
  official: {
    id: string;
    name: string;
    roblox_group_name: string | null;
    roblox_group_icon: string | null;
    icon_url?: string | null;
    discord_guild_name: string | null;
    member_count: number;
  } | null;
}

const DEFAULT_CONFIG: SiteConfig = {
  maintenance_mode: false,
  maintenance_message: "Mantra is getting an update. We'll be back shortly.",
  signups_enabled: true,
  workspace_creation_enabled: true,
  pro_price: "$4.99",
  ultra_price: "$8.99",
  official_workspace_id: null,
  official: null,
};

/** Public: used by every page (maintenance screen, prices, the Mantra page). */
export const getSiteConfig = createServerFn({ method: "GET" }).handler(
  async (): Promise<SiteConfig> => {
    const { data, error } = await anonClient()
      .from("site_settings")
      .select(
        "maintenance_mode, maintenance_message, signups_enabled, workspace_creation_enabled, pro_price, ultra_price, official_workspace_id",
      )
      .eq("id", 1)
      .maybeSingle();
    if (error || !data) return DEFAULT_CONFIG;
    const cfg = {
      ...DEFAULT_CONFIG,
      ...(data as Partial<SiteConfig>),
      official: null,
    } as SiteConfig;
    if (cfg.official_workspace_id) {
      const db = serviceClient();
      const [{ data: ws }, { count }] = await Promise.all([
        db
          .from("workspaces")
          .select("id, name, icon_url, roblox_group_name, roblox_group_icon, discord_guild_name")
          .eq("id", cfg.official_workspace_id)
          .maybeSingle(),
        db
          .from("workspace_members")
          .select("user_id", { count: "exact", head: true })
          .eq("workspace_id", cfg.official_workspace_id),
      ]);
      if (ws)
        cfg.official = {
          ...(ws as Omit<NonNullable<SiteConfig["official"]>, "member_count">),
          member_count: count ?? 0,
        };
    }
    return cfg;
  },
);

export const adminUpdateSiteConfig = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      maintenance_mode: z.boolean().optional(),
      maintenance_message: z.string().trim().min(3).max(300).optional(),
      signups_enabled: z.boolean().optional(),
      workspace_creation_enabled: z.boolean().optional(),
      pro_price: z.string().trim().min(1).max(20).optional(),
      ultra_price: z.string().trim().min(1).max(20).optional(),
      official_workspace_id: z.string().uuid().nullable().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { error } = await serviceClient()
      .from("site_settings")
      .update({ ...data, updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (error) fail(error, "Settings could not be saved.");
    return { ok: true };
  });

/** Can this person get past maintenance mode? */
export const getMaintenanceAccess = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => ({
    bypass: await hasSiteRole(context.supabase, context.userId, "admin"),
  }));

// ------------------------------------------------------------------------------ team
export interface TeamMember {
  id: string;
  user_id: string | null;
  name: string;
  role: string;
  bio: string | null;
  avatar_url: string | null;
  roblox_username: string | null;
  link: string | null;
  is_founder: boolean;
  position: number;
}

export const listTeam = createServerFn({ method: "GET" }).handler(async () => {
  const { data, error } = await anonClient()
    .from("site_team")
    .select("*")
    .order("position")
    .order("created_at");
  if (error) return [] as TeamMember[];
  return data as TeamMember[];
});

const teamInput = z.object({
  id: z.string().uuid().optional(),
  /** The account this person signs in with. Name and picture come from it. */
  user_id: z.string().uuid(),
  role: z.string().trim().min(1).max(60),
  bio: z.string().trim().max(300).nullable(),
  link: z
    .string()
    .trim()
    .url()
    .max(300)
    .regex(/^https?:\/\//, "Use a web link.")
    .nullable(),
  is_founder: z.boolean(),
  position: z.number().int().min(0).max(999),
});

/** Name, picture and Roblox username of an account, as the rest of the site shows them. */
async function accountCard(userId: string) {
  const db = serviceClient();
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error || !data.user) throw new Error("That account doesn't exist anymore.");
  const m = (data.user.user_metadata ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof m[k] === "string" && m[k] ? (m[k] as string) : null);
  const { data: verified } = await db
    .from("verified_accounts")
    .select("roblox_username")
    .eq("user_id", userId)
    .limit(1);
  const roblox =
    str("roblox_username") ??
    ((verified ?? [])[0] as { roblox_username?: string } | undefined)?.roblox_username ??
    null;
  return {
    name: (
      str("full_name") ??
      str("preferred_username") ??
      str("name") ??
      roblox ??
      "Mantra team"
    ).slice(0, 60),
    avatar_url:
      str("discord_avatar") ?? str("avatar_url") ?? str("roblox_avatar") ?? str("picture"),
    roblox_username: roblox,
  };
}

export const adminSaveTeamMember = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(teamInput)
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { id, ...values } = data;
    const account = await accountCard(values.user_id);
    const row = { ...values, ...account };
    const db = serviceClient();
    const { error } = id
      ? await db.from("site_team").update(row).eq("id", id)
      : await db.from("site_team").insert(row);
    if (error?.code === "23505") throw new Error("That person is already on the team page.");
    if (error) fail(error, "The team member could not be saved.");
    return { ok: true };
  });

export const adminDeleteTeamMember = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { error } = await serviceClient().from("site_team").delete().eq("id", data.id);
    if (error) fail(error);
    return { ok: true };
  });

// ------------------------------------------------------------------------ legal pages
export type LegalSlug = "privacy" | "terms";
export interface SitePage {
  slug: LegalSlug;
  title: string;
  body: string;
  updated_at: string | null;
}

export const getSitePage = createServerFn({ method: "GET" })
  .inputValidator(z.object({ slug: z.enum(["privacy", "terms"]) }))
  .handler(async ({ data }) => {
    const { data: row } = await anonClient()
      .from("site_pages")
      .select("slug, title, body, updated_at")
      .eq("slug", data.slug)
      .maybeSingle();
    return (row as SitePage | null) ?? null;
  });

export const adminSaveSitePage = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      slug: z.enum(["privacy", "terms"]),
      title: z.string().trim().min(2).max(80),
      body: z.string().max(60000),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { error } = await serviceClient()
      .from("site_pages")
      .upsert(
        { ...data, updated_by: context.userId, updated_at: new Date().toISOString() },
        { onConflict: "slug" },
      );
    if (error) fail(error, "The page could not be saved.");
    return { ok: true };
  });

// ------------------------------------------------------------------------------ inbox
export type NotificationStyle = "info" | "update" | "warning" | "success";
export interface Notification {
  id: string;
  kind: string;
  style?: NotificationStyle;
  sender?: string | null;
  title: string;
  body: string | null;
  link: string | null;
  workspace_id: string | null;
  read_at: string | null;
  created_at: string;
}

export const listNotifications = createServerFn({ method: "GET" })
  .middleware([requireMantraAuthAllowSuspended])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("notifications")
      .select("*")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return [] as Notification[];
    return data as Notification[];
  });

export const markNotifications = createServerFn({ method: "POST" })
  .middleware([requireMantraAuthAllowSuspended])
  .inputValidator(
    z.object({
      ids: z.array(z.string().uuid()).max(100).optional(),
      remove: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const base = context.supabase.from("notifications");
    let q = data.remove
      ? base.delete().eq("user_id", context.userId)
      : base
          .update({ read_at: new Date().toISOString() })
          .eq("user_id", context.userId)
          .is("read_at", null);
    if (data.ids?.length) q = q.in("id", data.ids);
    const { error } = await q;
    if (error) fail(error);
    return { ok: true };
  });

// ------------------------------------------------------------------- sign-up terms
/** Records that the signed-in person agreed to the short terms shown when they join. */
export const acceptTerms = createServerFn({ method: "POST" })
  .middleware([requireMantraAuthAllowSuspended])
  .handler(async ({ context }) => {
    const at = new Date().toISOString();
    try {
      const db = serviceClient();
      const { data, error } = await db.auth.admin.getUserById(context.userId);
      if (error || !data.user) throw new Error("Please sign in again.");
      const { error: upError } = await db.auth.admin.updateUserById(context.userId, {
        user_metadata: { ...(data.user!.user_metadata ?? {}), terms_accepted_at: at },
      });
      if (upError) throw new Error("That didn't save. Try again.");
      return { at };
    } catch (e) {
      // No admin key on this server (local dev): save with the member's own session instead.
      if (context.session !== "supabase") throw e;
    }
    const url = supabaseUrl();
    const key = supabasePublishableKey();
    const token = getRequest().headers.get("authorization");
    if (!url || !key || !token) throw new Error("That didn't save. Try again.");
    const res = await fetch(`${url}/auth/v1/user`, {
      method: "PUT",
      headers: { apikey: key, Authorization: token, "Content-Type": "application/json" },
      body: JSON.stringify({
        data: { ...(context.user.user_metadata ?? {}), terms_accepted_at: at },
      }),
    });
    if (!res.ok) throw new Error("That didn't save. Try again.");
    return { at };
  });

// ------------------------------------------------------------ workspace picture review
export interface IconReview {
  id: string;
  name: string;
  icon_url: string | null;
  pending_icon_url: string;
  icon_submitted_at: string | null;
  roblox_group_name: string | null;
  owner_name: string | null;
}

/** Pictures waiting for the Mantra team (moderators and admins). */
export const listIconReviews = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteRole(context.supabase, context.userId, "moderator");
    const db = serviceClient();
    const { data, error } = await db
      .from("workspaces")
      .select(
        "id, name, icon_url, pending_icon_url, icon_submitted_at, roblox_group_name, owner_id",
      )
      .eq("icon_status", "pending")
      .not("pending_icon_url", "is", null)
      .order("icon_submitted_at")
      .limit(100);
    if (error) fail(error);
    const rows = (data ?? []) as (Omit<IconReview, "owner_name"> & { owner_id: string })[];
    const owners = [...new Set(rows.map((r) => r.owner_id))];
    const { data: profiles } = owners.length
      ? await db.from("profiles").select("id, display_name").in("id", owners)
      : { data: [] };
    const names = new Map(
      ((profiles ?? []) as { id: string; display_name: string | null }[]).map((p) => [
        p.id,
        p.display_name,
      ]),
    );
    return rows.map(({ owner_id, ...r }) => ({
      ...r,
      owner_name: names.get(owner_id) ?? null,
    })) satisfies IconReview[];
  });

export const reviewIcon = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      workspaceId: z.string().uuid(),
      approve: z.boolean(),
      note: z.string().trim().max(300).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteCan(context.supabase, context.userId, "decide");
    const db = serviceClient();
    const { data: ws } = await db
      .from("workspaces")
      .select("id, name, owner_id, pending_icon_url")
      .eq("id", data.workspaceId)
      .maybeSingle();
    const w = ws as {
      id: string;
      name: string;
      owner_id: string;
      pending_icon_url: string | null;
    } | null;
    if (!w?.pending_icon_url) throw new Error("There's nothing to review for this workspace.");
    const { error } = await db
      .from("workspaces")
      .update(
        data.approve
          ? {
              icon_url: w.pending_icon_url,
              pending_icon_url: null,
              icon_status: "approved",
              icon_review_note: null,
            }
          : {
              pending_icon_url: null,
              icon_status: "rejected",
              icon_review_note: data.note || null,
            },
      )
      .eq("id", w.id);
    if (error) fail(error);
    await db.from("notifications").insert({
      user_id: w.owner_id,
      kind: "picture",
      title: data.approve
        ? `The new picture for ${w.name} is live`
        : `The new picture for ${w.name} wasn't approved`,
      body: data.approve ? null : data.note || "Try a different picture.",
      link: `/w/${w.id}/settings`,
      workspace_id: w.id,
    });
    return { ok: true };
  });

// ------------------------------------------------------------- messages from Mantra
type Audience = "everyone" | "owners" | "team";

async function audienceIds(audience: Audience): Promise<string[]> {
  const db = serviceClient();
  if (audience === "team") {
    const [a, s] = await Promise.all([
      db.from("platform_admins").select("user_id"),
      db.from("site_staff").select("user_id"),
    ]);
    return [
      ...new Set(
        [
          ...((a.data ?? []) as { user_id: string }[]),
          ...((s.data ?? []) as { user_id: string }[]),
        ].map((r) => r.user_id),
      ),
    ];
  }
  if (audience === "owners") {
    const { data } = await db.from("workspaces").select("owner_id").limit(10000);
    return [...new Set(((data ?? []) as { owner_id: string }[]).map((r) => r.owner_id))];
  }
  const ids: string[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    const users = data?.users ?? [];
    ids.push(...users.map((u) => u.id));
    if (users.length < 1000) break;
  }
  return ids;
}

/** Admins send a message to everyone's inbox (and to their phones, if push is on). */
export const adminBroadcast = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      title: z.string().trim().min(2).max(120),
      body: z.string().trim().max(600).optional(),
      link: z
        .string()
        .trim()
        .max(300)
        .regex(/^\/(?!\/)/, "Use a page on Mantra, like /pricing.")
        .optional()
        .or(z.literal("")),
      style: z.enum(["info", "update", "warning", "success"]),
      audience: z.enum(["everyone", "owners", "team"]),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const ids = await audienceIds(data.audience);
    const rows = ids.map((user_id) => ({
      user_id,
      kind: "broadcast",
      style: data.style,
      sender: "Mantra",
      title: data.title,
      body: data.body || null,
      link: data.link || null,
    }));
    const db = serviceClient();
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await db.from("notifications").insert(rows.slice(i, i + 500));
      if (error) fail(error, "The message could not be sent.");
    }
    return { sent: rows.length };
  });

// ------------------------------------------------------------------- push notifications
/** The public half of the push key. The bot publishes it; browsers need it to subscribe. */
export const getPushKey = createServerFn({ method: "GET" }).handler(async () => {
  const { data } = await anonClient()
    .from("site_settings")
    .select("push_public_key")
    .eq("id", 1)
    .maybeSingle();
  return (data as { push_public_key?: string | null } | null)?.push_public_key ?? null;
});

export const savePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      endpoint: z
        .string()
        .url()
        .max(1000)
        .refine(isPushEndpoint, "This browser's notifications aren't supported."),
      p256dh: z.string().min(20).max(200),
      auth: z.string().min(10).max(100),
      userAgent: z.string().max(300).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { error } = await serviceClient()
      .from("push_subscriptions")
      .upsert(
        {
          endpoint: data.endpoint,
          user_id: context.userId,
          p256dh: data.p256dh,
          auth: data.auth,
          user_agent: data.userAgent ?? null,
        },
        { onConflict: "endpoint" },
      );
    if (error) fail(error, "Notifications could not be turned on.");
    // A first notification so they can see it works.
    await serviceClient().from("notifications").insert({
      user_id: context.userId,
      kind: "broadcast",
      style: "success",
      sender: "Mantra",
      title: "Notifications are on",
      body: "You'll get announcements, support replies and workspace news on this device.",
      link: "/dashboard?tab=inbox",
    });
    return { ok: true };
  });

export const removePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ endpoint: z.string().max(1000) }))
  .handler(async ({ context, data }) => {
    await serviceClient()
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", data.endpoint)
      .eq("user_id", context.userId);
    return { ok: true };
  });

// ------------------------------------------------------------------- account settings
export type NotificationPrefs = {
  announcements: boolean;
  workspace: boolean;
  support: boolean;
  mantra: boolean;
};
export const DEFAULT_PREFS: NotificationPrefs = {
  announcements: true,
  workspace: true,
  support: true,
  mantra: true,
};

export const getAccountSettings = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const m = (context.user.user_metadata ?? {}) as Record<string, unknown>;
    // Push device count is a nice-to-have: never let it block the settings page.
    let count = 0;
    try {
      const res = await serviceClient()
        .from("push_subscriptions")
        .select("endpoint", { count: "exact", head: true })
        .eq("user_id", context.userId);
      count = res.count ?? 0;
    } catch {
      count = 0;
    }
    return {
      prefs: {
        ...DEFAULT_PREFS,
        ...((m["notification_prefs"] as Partial<NotificationPrefs>) ?? {}),
      },
      termsAcceptedAt: (m["terms_accepted_at"] as string | undefined) ?? null,
      pushDevices: count,
      email: context.user.email?.endsWith(".invalid") ? null : (context.user.email ?? null),
    };
  });

export const saveNotificationPrefs = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      announcements: z.boolean(),
      workspace: z.boolean(),
      support: z.boolean(),
      mantra: z.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    let saved = false;
    try {
      const db = serviceClient();
      const { data: u } = await db.auth.admin.getUserById(context.userId);
      if (!u?.user) throw new Error("Please sign in again.");
      const { error } = await db.auth.admin.updateUserById(context.userId, {
        user_metadata: { ...(u.user.user_metadata ?? {}), notification_prefs: data },
      });
      if (error) throw new Error("Your settings could not be saved.");
      saved = true;
    } catch (e) {
      if (e instanceof Error && e.message === "Please sign in again.") throw e;
      // No admin key on this server (local dev): save with the member's own session instead.
    }
    if (!saved) {
      // Bearer sign-in: update the user's own metadata with their token (RLS auth path).
      const url = supabaseUrl();
      const key = supabasePublishableKey();
      const token = getRequest().headers.get("authorization");
      if (context.session !== "supabase" || !url || !key || !token) {
        throw new Error("Your settings could not be saved.");
      }
      const res = await fetch(`${url}/auth/v1/user`, {
        method: "PUT",
        headers: {
          apikey: key,
          Authorization: token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ data: { notification_prefs: data } }),
      });
      if (!res.ok) throw new Error("Your settings could not be saved.");
    }
    return { ok: true };
  });
