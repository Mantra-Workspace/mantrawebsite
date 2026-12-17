import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { hasSiteRole, requireSiteRole } from "./access.server";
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
    discord_guild_name: string | null;
    member_count: number;
  } | null;
}

const DEFAULT_CONFIG: SiteConfig = {
  maintenance_mode: false,
  maintenance_message: "Mantra is getting an update. We'll be back shortly.",
  signups_enabled: true,
  workspace_creation_enabled: true,
  pro_price: "$1.99",
  ultra_price: "$4.99",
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
          .select("id, name, roblox_group_name, roblox_group_icon, discord_guild_name")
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
  name: z.string().trim().min(1).max(60),
  role: z.string().trim().min(1).max(60),
  bio: z.string().trim().max(300).nullable(),
  avatar_url: z
    .string()
    .trim()
    .url()
    .max(500)
    .regex(/^https:\/\//, "Use an https link.")
    .nullable(),
  roblox_username: z
    .string()
    .trim()
    .regex(/^\w{3,20}$/, "That isn't a Roblox username.")
    .nullable(),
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

export const adminSaveTeamMember = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(teamInput)
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { id, ...values } = data;
    // No picture given: use their Roblox headshot.
    if (!values.avatar_url && values.roblox_username) {
      const res = await fetch("https://users.roblox.com/v1/usernames/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ usernames: [values.roblox_username], excludeBannedUsers: true }),
      }).catch(() => null);
      const user = res?.ok ? ((await res.json()) as { data: { id: number }[] }).data[0] : undefined;
      if (user) {
        const pic = await fetch(
          `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${user.id}&size=420x420&format=Png&isCircular=false`,
        ).catch(() => null);
        const body = pic?.ok
          ? ((await pic.json()) as { data: { imageUrl: string | null }[] })
          : null;
        values.avatar_url = body?.data[0]?.imageUrl ?? null;
      }
    }
    const db = serviceClient();
    const { error } = id
      ? await db.from("site_team").update(values).eq("id", id)
      : await db.from("site_team").insert(values);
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
export interface Notification {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  workspace_id: string | null;
  read_at: string | null;
  created_at: string;
}

export const listNotifications = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("notifications")
      .select("id, kind, title, body, link, workspace_id, read_at, created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return [] as Notification[];
    return data as Notification[];
  });

export const markNotifications = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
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
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const db = serviceClient();
    const { data, error } = await db.auth.admin.getUserById(context.userId);
    if (error || !data.user) throw new Error("Please sign in again.");
    const at = new Date().toISOString();
    const { error: upError } = await db.auth.admin.updateUserById(context.userId, {
      user_metadata: { ...(data.user!.user_metadata ?? {}), terms_accepted_at: at },
    });
    if (upError) throw new Error("That didn't save. Try again.");
    return { at };
  });
