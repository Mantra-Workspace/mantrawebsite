import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { anonClient, authProviders, safeEqual, serviceClient } from "./service.server";

/**
 * Is the one-time admin setup still open? Public, and reveals nothing except
 * whether the site has an admin yet.
 */
export const getSetupStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { data, error } = await anonClient().rpc("mantra_admin_exists");
  if (error) return { open: false, databaseReady: false, needsKey: false };
  return {
    open: data !== true,
    databaseReady: true,
    needsKey: !!process.env["MANTRA_SETUP_KEY"],
  };
});

/**
 * Makes the signed-in account the first admin. Runs with the service role on the
 * server only; the database function refuses once any admin exists.
 */
export const claimFirstAdmin = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ key: z.string().max(200).optional() }))
  .handler(async ({ context, data }) => {
    const expected = process.env["MANTRA_SETUP_KEY"];
    if (expected && !safeEqual(data.key ?? "", expected)) {
      throw new Error("That setup key is not right.");
    }
    const { data: claimed, error } = await serviceClient().rpc("mantra_claim_first_admin", {
      p_user: context.userId,
    });
    if (error) throw new Error("Setup could not be completed. Is the database update applied?");
    if (claimed !== true) throw new Error("This site already has an admin.");
    return { ok: true };
  });

/** Public, non-secret site settings (the Discord client ID for invite links). */
export const getSiteSettings = createServerFn({ method: "GET" }).handler(async () => {
  const { data } = await anonClient()
    .from("site_settings")
    .select("discord_client_id")
    .eq("id", 1)
    .maybeSingle();
  return {
    discordClientId:
      (data as { discord_client_id: string | null } | null)?.discord_client_id ??
      process.env["VITE_DISCORD_CLIENT_ID"] ??
      null,
  };
});

export type SetupCheck = { id: string; label: string; done: boolean; help: string };

/** Live setup checklist for the admin Setup tab. */
export const adminSetupStatus = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("mantra_is_platform_admin");
    if (isAdmin !== true) throw new Error("You don't have access to this page.");
    const [{ data: settings }, providers] = await Promise.all([
      context.supabase
        .from("site_settings")
        .select("discord_client_id, bot_last_seen, setup_dismissed_at")
        .eq("id", 1)
        .maybeSingle(),
      authProviders().catch(() => ({}) as Record<string, boolean>),
    ]);
    const s = settings as {
      discord_client_id: string | null;
      bot_last_seen: string | null;
      setup_dismissed_at: string | null;
    } | null;
    const robloxOn = Object.entries(providers).some(([k, v]) => k.includes("roblox") && v);
    const botOnline = !!s?.bot_last_seen && Date.now() - Date.parse(s.bot_last_seen) < 3 * 60000;
    const checks: SetupCheck[] = [
      {
        id: "admin",
        label: "Admin account created",
        done: true,
        help: "You're the site admin.",
      },
      {
        id: "discord-login",
        label: "Discord sign-in turned on",
        done: providers["discord"] === true,
        help: "Supabase → Authentication → Providers → Discord. Paste your Discord app's client ID and secret there.",
      },
      {
        id: "roblox-login",
        label: "Roblox sign-in turned on",
        done: robloxOn,
        help: "Supabase → Authentication → Providers → add a custom OIDC provider named custom:roblox with your Roblox OAuth app.",
      },
      {
        id: "discord-client",
        label: "Discord bot client ID saved",
        done: !!s?.discord_client_id,
        help: "Paste the Application ID from the Discord Developer Portal below. It's public, so it's safe to store.",
      },
      {
        id: "bot-online",
        label: "Bot is running",
        done: botOnline,
        help: "Start the bot from the bot/ folder with its .env filled in. The token stays on the bot's server, never on the website.",
      },
    ];
    return {
      checks,
      complete: checks.every((c) => c.done),
      dismissed: !!s?.setup_dismissed_at,
      discordClientId: s?.discord_client_id ?? "",
    };
  });

export const adminUpdateSettings = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      discordClientId: z
        .string()
        .regex(/^\d{17,20}$/, "The client ID should be 17 to 20 digits.")
        .nullable(),
      dismiss: z.boolean(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { error } = await context.supabase.rpc("mantra_admin_update_settings", {
      p_discord_client_id: data.discordClientId,
      p_dismiss: data.dismiss,
    });
    if (error)
      throw new Error(error.code === "P0001" ? error.message : "Settings could not be saved.");
    return { ok: true };
  });
