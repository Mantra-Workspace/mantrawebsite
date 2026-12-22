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

/** The error the server gives when an email account still has to connect them. */
export const CONNECT_FIRST = "Connect Roblox and Discord to finish signing in.";
