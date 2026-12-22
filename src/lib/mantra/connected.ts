// Email accounts must connect Roblox and Discord. The proof lives in the login record's
// app_metadata, which only the server can change: people can edit their own user_metadata,
// so an ID in there proves nothing.

export const LINKS_KEY = "mantra_links";
export type Links = { discord: string | null; roblox: string | null };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
const text = (v: unknown) => (typeof v === "string" && v ? v : null);

export function readLinks(appMetadata: unknown): Links {
  const raw = isObject(appMetadata) ? appMetadata[LINKS_KEY] : null;
  if (!isObject(raw)) return { discord: null, roblox: null };
  return { discord: text(raw["discord"]), roblox: text(raw["roblox"]) };
}

export function hasBoth(appMetadata: unknown) {
  const l = readLinks(appMetadata);
  return !!l.discord && !!l.roblox;
}

type LoginRecord = {
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
  last_sign_in_at?: string | null;
  identities?: { provider: string; identity_data?: Record<string, unknown> | null }[] | null;
};

/**
 * The Discord and Roblox IDs that were really proven for an account. An ID in user_metadata only
 * counts when nobody can have typed it in: editing it takes a Supabase sign-in, and accounts made
 * by a Discord or Roblox login never have one.
 */
export function trustedIds(user: LoginRecord | null | undefined): Links {
  const links = readLinks(user?.app_metadata);
  const meta = user?.last_sign_in_at ? {} : (user?.user_metadata ?? {});
  const identity = (...names: string[]) => {
    const data = user?.identities?.find((i) => names.includes(i.provider))?.identity_data;
    return text(data?.["sub"]) ?? text(data?.["provider_id"]);
  };
  return {
    discord: links.discord ?? identity("discord") ?? text(meta["discord_id"]),
    roblox: links.roblox ?? identity("custom:roblox", "roblox") ?? text(meta["roblox_id"]),
  };
}

/** user_metadata as the rest of the server may read it: IDs that were not proven are taken out. */
export function trustedMetadata(user: LoginRecord): Record<string, unknown> {
  const ids = trustedIds(user);
  const meta: Record<string, unknown> = { ...(user.user_metadata ?? {}) };
  if (ids.discord) meta["discord_id"] = ids.discord;
  else for (const k of ["discord_id", "discord_name", "discord_avatar"]) delete meta[k];
  if (ids.roblox) meta["roblox_id"] = ids.roblox;
  else for (const k of ["roblox_id", "roblox_name", "roblox_username"]) delete meta[k];
  const raw = isObject(user.app_metadata) ? user.app_metadata[LINKS_KEY] : null;
  const name = isObject(raw) ? text(raw["roblox_username"]) : null;
  if (name) meta["roblox_username"] = name;
  return meta;
}

/** The error the server gives when an email account still has to connect them. */
export const CONNECT_FIRST = "Connect Roblox and Discord to finish signing in.";
