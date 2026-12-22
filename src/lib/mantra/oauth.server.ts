import { activeSuspension, readModeration, type Suspension } from "./account-mod";
import { createClient } from "@supabase/supabase-js";
import { supabaseUrl } from "./public-env.server";
import { hasPin } from "./pin.server";
import {
  hasBoth,
  LINKS_KEY,
  readLinks,
  trustedIds,
  trustedMetadata,
  type Links,
} from "./connected";
import { LOCAL_ADMIN_ID } from "./local-dev";
import { localAdminUser } from "./local-dev.server";
import { safePath } from "./safe-url";

// First-party OAuth (Discord + Roblox) and our own signed session cookie.
// Supabase is used only as the data store (users, profiles, workspaces); Supabase Auth
// is never used for these logins and the browser is never sent to Supabase.

export type Provider = "discord" | "roblox";

export type SessionUser = {
  id: string;
  email: string | null;
  user_metadata: Record<string, unknown>;
  suspension: Suspension | null;
  identities: { provider: string; id: string; identity_data?: { [key: string]: unknown } }[];
};

type OAuthProfile = {
  provider: Provider;
  providerId: string;
  username: string;
  displayName: string;
  email: string | null;
  avatarUrl: string | null;
};

const SESSION_COOKIE = "mantra_session";
const OAUTH_COOKIE = "mantra_oauth";
const SESSION_DAYS = 30;
const DISCORD_CLIENT_ID_DEFAULT = "1583148258031566952";

function env(name: string) {
  return process.env[name]?.trim() || undefined;
}

function sessionSecret() {
  const secret =
    env("MANTRA_SESSION_SECRET") ?? env("SUPABASE_SERVICE_ROLE_KEY") ?? env("SUPABASE_JWT_SECRET");
  if (secret) return secret;
  // Anyone can read this file, so a built-in secret would let them sign in as anybody.
  if (process.env["NODE_ENV"] === "development") return "mantra-dev-session-secret";
  throw new Error("The server is missing MANTRA_SESSION_SECRET.");
}

function service() {
  const url = supabaseUrl();
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("The server is missing SUPABASE_SERVICE_ROLE_KEY.");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// ---------------------------------------------------------------------------------------------
// Signed values (HMAC-SHA256) and cookies
// ---------------------------------------------------------------------------------------------

function b64url(bytes: Uint8Array) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlEncode(text: string) {
  return b64url(new TextEncoder().encode(text));
}

function b64urlDecode(text: string) {
  const pad = text.length % 4 ? "=".repeat(4 - (text.length % 4)) : "";
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function hmac(value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(sessionSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return b64url(new Uint8Array(sig));
}

/**
 * What a signed value is for. It is part of the signature, so the cookie for a half-finished
 * sign-in can never be passed off as a session.
 */
type Purpose = "session" | "pending" | "oauth";
const signature = (purpose: Purpose, body: string) =>
  hmac(purpose === "session" ? body : `${purpose}:${body}`);

async function signPayload<T extends { exp: number }>(purpose: Purpose, payload: T) {
  const body = b64urlEncode(JSON.stringify(payload));
  return `${body}.${await signature(purpose, body)}`;
}

async function verifyPayload<T>(purpose: Purpose, token: string | undefined): Promise<T | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = await signature(purpose, body);
  if (expected.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  if (diff !== 0) return null;
  try {
    const data = JSON.parse(b64urlDecode(body)) as T & { exp?: number };
    if (typeof data.exp !== "number" || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(request: Request) {
  const out: Record<string, string> = {};
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function isHttps(request: Request) {
  const proto =
    request.headers.get("x-forwarded-proto") ?? new URL(request.url).protocol.replace(":", "");
  return proto === "https";
}

function cookie(name: string, value: string, maxAge: number, request: Request) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ];
  if (isHttps(request)) parts.push("Secure");
  return parts.join("; ");
}

type SessionPayload = { uid: string; provider: Provider; exp: number; iat?: number };

export async function getSessionFromRequest(request: Request): Promise<SessionPayload | null> {
  const token = parseCookies(request)[SESSION_COOKIE];
  const data = await verifyPayload<SessionPayload>("session", token);
  if (!data || typeof data.uid !== "string" || !data.uid) return null;
  if (data.provider !== "discord" && data.provider !== "roblox") return null;
  // Values signed before sessions had their own signature: a half-done sign-in is not a session.
  if ("step" in data || "state" in data) return null;
  return data;
}

/** When a session was made. Older cookies don't say, but they always last the same time. */
export const sessionIssuedAt = (s: { exp: number; iat?: number }) =>
  s.iat ?? s.exp - SESSION_DAYS * 86400000;

/** Login record key: sessions made before this moment no longer count. */
export const SESSIONS_AFTER_KEY = "mantra_sessions_after";

export function sessionRevoked(appMetadata: unknown, issuedAt: number) {
  const after = (appMetadata as Record<string, unknown> | null | undefined)?.[SESSIONS_AFTER_KEY];
  return typeof after === "number" && issuedAt < after;
}

/** Signs an account out on every device. Give the current browser a new session afterwards. */
export async function endAllSessions(uid: string) {
  const admin = service();
  const { data, error } = await admin.auth.admin.getUserById(uid);
  if (error || !data.user) throw new Error("Please sign in again.");
  const { error: upError } = await admin.auth.admin.updateUserById(uid, {
    app_metadata: { ...(data.user.app_metadata ?? {}), [SESSIONS_AFTER_KEY]: Date.now() },
  });
  if (upError) throw new Error("That didn't save. Try again.");
}

export async function sessionCookieHeader(uid: string, provider: Provider, request: Request) {
  const iat = Date.now();
  const exp = iat + SESSION_DAYS * 86400000;
  const token = await signPayload("session", { uid, provider, iat, exp } satisfies SessionPayload);
  return cookie(SESSION_COOKIE, token, SESSION_DAYS * 86400, request);
}

export function clearSessionCookieHeader(request: Request) {
  return cookie(SESSION_COOKIE, "", 0, request);
}

/**
 * Loads the signed-in user from the Supabase user directory and rebuilds their linked identities.
 * Null when the account is gone, or has been signed out everywhere since this session was made.
 */
export async function loadSessionUser(session: SessionPayload): Promise<SessionUser | null> {
  const { uid } = session;
  // Dev-only local admin. Never active in a production build.
  if (uid === LOCAL_ADMIN_ID && process.env["NODE_ENV"] === "development") {
    const lu = localAdminUser();
    const meta = lu.user_metadata as Record<string, unknown>;
    const discordId = String(meta["discord_id"] ?? "");
    const robloxId = String(meta["roblox_id"] ?? "");
    return {
      id: lu.id,
      email: lu.email,
      user_metadata: meta,
      suspension: null,
      identities: [
        {
          provider: "discord",
          id: discordId,
          identity_data: { preferred_username: meta["discord_name"], full_name: meta["full_name"] },
        },
        {
          provider: "custom:roblox",
          id: robloxId,
          identity_data: {
            preferred_username: meta["roblox_username"],
            sub: robloxId,
            name: meta["roblox_username"],
          },
        },
      ],
    };
  }
  const admin = service();
  const { data, error } = await admin.auth.admin.getUserById(uid);
  if (error || !data.user) return null;
  const u = data.user;
  if (sessionRevoked(u.app_metadata, sessionIssuedAt(session))) return null;
  const meta = trustedMetadata(u);
  const identities: SessionUser["identities"] = [];
  const discordId = meta["discord_id"];
  if (typeof discordId === "string" && discordId) {
    const name = (meta["discord_name"] ?? meta["full_name"] ?? null) as string | null;
    identities.push({
      provider: "discord",
      id: discordId,
      identity_data: { preferred_username: name, full_name: name },
    });
  }
  const robloxId = meta["roblox_id"];
  if (typeof robloxId === "string" && robloxId) {
    const name = (meta["roblox_username"] ?? meta["roblox_name"] ?? null) as string | null;
    identities.push({
      provider: "custom:roblox",
      id: robloxId,
      identity_data: { preferred_username: name, sub: robloxId, name },
    });
  }
  return {
    id: u.id,
    email: u.email ?? null,
    user_metadata: meta,
    suspension: activeSuspension(readModeration(u.app_metadata)),
    identities,
  };
}

// ---------------------------------------------------------------------------------------------
// Provider config + URLs
// ---------------------------------------------------------------------------------------------

function discordConfig() {
  return {
    clientId: env("DISCORD_CLIENT_ID") ?? DISCORD_CLIENT_ID_DEFAULT,
    clientSecret: env("DISCORD_CLIENT_SECRET"),
  };
}

function robloxConfig() {
  return {
    clientId: env("ROBLOX_CLIENT_ID"),
    clientSecret: env("ROBLOX_CLIENT_SECRET"),
  };
}

function publicOrigin(request: Request) {
  const override = env("MANTRA_PUBLIC_URL");
  if (override) return override.replace(/\/+$/, "");
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? url.host;
  const proto = request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "");
  return `${proto}://${host}`;
}

function callbackUrl(request: Request, provider: Provider) {
  return `${publicOrigin(request)}/auth/${provider}/callback`;
}

function safeNext(next: string | null | undefined, fallback: string) {
  return safePath(next) ?? fallback;
}

function redirect(location: string, cookies: string[] = []) {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers });
}

// ---------------------------------------------------------------------------------------------
// Provider API calls (server only)
// ---------------------------------------------------------------------------------------------

async function fetchDiscordProfile(request: Request, code: string): Promise<OAuthProfile> {
  const { clientId, clientSecret } = discordConfig();
  if (!clientSecret) throw new Error("Discord login is not set up yet.");
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "authorization_code",
    code,
    redirect_uri: callbackUrl(request, "discord"),
  });
  const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body,
  });
  const token = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
    error?: string;
  };
  if (!tokenRes.ok || !token.access_token) {
    throw new Error(token.error_description ?? "Discord did not accept the login. Try again.");
  }
  const userRes = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
  });
  const u = (await userRes.json().catch(() => ({}))) as {
    id?: string;
    username?: string;
    global_name?: string | null;
    email?: string | null;
    avatar?: string | null;
    verified?: boolean;
  };
  if (!userRes.ok || !u.id) throw new Error("Discord account details could not be loaded.");
  const username = u.username ?? "discord-user";
  return {
    provider: "discord",
    providerId: u.id,
    username,
    displayName: u.global_name?.trim() || username,
    // Anyone can type any address into Discord: only one they confirmed says who they are.
    email: u.verified === true ? (u.email ?? null) : null,
    avatarUrl: u.avatar
      ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128`
      : null,
  };
}

async function fetchRobloxProfile(request: Request, code: string): Promise<OAuthProfile> {
  const { clientId, clientSecret } = robloxConfig();
  if (!clientId || !clientSecret) throw new Error("Roblox login is not set up yet.");
  // Roblox allows one client authentication method: send the credentials in the body only.
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: callbackUrl(request, "roblox"),
    client_id: clientId,
    client_secret: clientSecret,
  });
  const tokenRes = await fetch("https://apis.roblox.com/oauth/v1/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body,
  });
  const token = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
    error?: string;
  };
  if (!tokenRes.ok || !token.access_token) {
    throw new Error(token.error_description ?? "Roblox did not accept the login. Try again.");
  }
  const userRes = await fetch("https://apis.roblox.com/oauth/v1/userinfo", {
    headers: { Authorization: `Bearer ${token.access_token}`, Accept: "application/json" },
  });
  const u = (await userRes.json().catch(() => ({}))) as {
    sub?: string;
    name?: string;
    nickname?: string;
    preferred_username?: string;
    picture?: string | null;
  };
  if (!userRes.ok || !u.sub) throw new Error("Roblox account details could not be loaded.");
  const username = u.preferred_username ?? u.name ?? "roblox-user";
  return {
    provider: "roblox",
    providerId: String(u.sub),
    username,
    displayName: u.nickname?.trim() || username,
    email: null,
    avatarUrl: u.picture ?? null,
  };
}

// ---------------------------------------------------------------------------------------------
// User directory in Supabase (admin API only for rows; no Supabase sessions)
// ---------------------------------------------------------------------------------------------

function metadataFor(profile: OAuthProfile) {
  return {
    full_name: profile.displayName,
    name: profile.username,
    preferred_username: profile.username,
    avatar_url: profile.avatarUrl,
    provider: profile.provider,
    provider_id: profile.providerId,
    [`${profile.provider}_id`]: profile.providerId,
    [`${profile.provider}_name`]: profile.username,
    [`${profile.provider}_avatar`]: profile.avatarUrl,
    ...(profile.provider === "roblox" ? { roblox_username: profile.username } : {}),
  };
}

type Admin = ReturnType<typeof service>;

type AuthUser = NonNullable<
  Awaited<ReturnType<Admin["auth"]["admin"]["getUserById"]>>["data"]["user"]
>;

/**
 * The account a Discord or Roblox login belongs to, going only by IDs that were really proven.
 * When old duplicates share one, the account that proved both wins, then the one the saved
 * Discord <-> Roblox link points at, then one that wasn't merged away.
 */
async function findUserByLogin(admin: Admin, provider: Provider, id: string, except?: string) {
  const hits: AuthUser[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("Accounts could not be loaded. Try again.");
    const users = data.users ?? [];
    hits.push(...users.filter((u) => u.id !== except && trustedIds(u)[provider] === id));
    if (users.length < 1000) break;
  }
  if (hits.length < 2) return hits[0] ?? null;
  const q = admin.from("verified_accounts").select("user_id");
  const { data } = await (provider === "discord"
    ? q.eq("discord_id", id)
    : q.eq("roblox_user_id", Number(id)));
  const linked = new Set(((data ?? []) as { user_id: string | null }[]).map((r) => r.user_id));
  const score = (u: AuthUser) =>
    (hasBoth(u.app_metadata) ? 4 : 0) +
    (linked.has(u.id) ? 2 : 0) +
    (u.user_metadata?.["merged_into"] ? 0 : 1);
  return hits.sort((x, y) => score(y) - score(x))[0] ?? null;
}

/**
 * Saves a login the person just proved. The IDs also go where only the server can write, and an
 * unproven ID for the other login is dropped.
 */
async function saveLogin(
  admin: Admin,
  user: AuthUser,
  profile: OAuthProfile,
  extra: { email?: string; email_confirm?: boolean } = {},
) {
  const links: Links = { ...trustedIds(user), [profile.provider]: profile.providerId };
  const other = profile.provider === "discord" ? "roblox" : "discord";
  // Supabase merges what it is given: a key only goes away when it is set to null.
  const meta: Record<string, unknown> = {
    ...(user.user_metadata ?? {}),
    ...metadataFor(profile),
    [`${other}_id`]: links[other],
    merged_into: null,
  };
  const { data, error } = await admin.auth.admin.updateUserById(user.id, {
    user_metadata: meta,
    app_metadata: linksInto(user.app_metadata, links, meta),
    ...extra,
  });
  if (error) throw new Error("Your account could not be updated. Try again.");
  await updateProfileRow(admin, user.id, profile);
  await saveVerifiedLink(admin, user.id, meta);
  return data.user ?? user;
}

function linksInto(app: unknown, links: Links, meta: Record<string, unknown>) {
  return {
    ...((app ?? {}) as Record<string, unknown>),
    [LINKS_KEY]: { ...links, roblox_username: meta["roblox_username"] ?? null },
  };
}

async function findUserByEmail(admin: Admin, email: string) {
  const wanted = email.toLowerCase();
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("Accounts could not be loaded. Try again.");
    const users = data.users ?? [];
    const hit = users.find((u) => (u.email ?? "").toLowerCase() === wanted);
    if (hit) return hit;
    if (users.length < 1000) break;
  }
  return null;
}

async function updateProfileRow(admin: Admin, uid: string, profile: OAuthProfile) {
  const patch: Record<string, unknown> = {
    display_name: profile.displayName,
    avatar_url: profile.avatarUrl,
  };
  if (profile.provider === "roblox") patch["roblox_username"] = profile.username;
  const { data: existing } = await admin.from("profiles").select("id").eq("id", uid).maybeSingle();
  if (existing) {
    const { error } = await admin.from("profiles").update(patch).eq("id", uid);
    if (error) console.error("[oauth] profile update failed:", error.message);
  } else {
    const { error } = await admin.from("profiles").insert({ id: uid, ...patch });
    if (error) console.error("[oauth] profile insert failed:", error.message);
  }
}

const PLACEHOLDER = "@login.mantra.invalid";

/** Whether an account could belong to whoever proved these logins: nothing else is linked to it. */
const fits = (user: AuthUser, proven: OAuthProfile[]) => {
  const ids = trustedIds(user);
  return proven.every((p) => !ids[p.provider] || ids[p.provider] === p.providerId);
};

async function findOrCreateUser(profile: OAuthProfile, partner: OAuthProfile): Promise<AuthUser> {
  const admin = service();
  const proven = [profile, partner];
  const through = await findUserThroughOtherProvider(admin, profile);
  const byEmail = profile.email ? await findUserByEmail(admin, profile.email) : null;
  const user =
    (await findUserByLogin(admin, profile.provider, profile.providerId)) ??
    (through && fits(through, proven) ? through : null) ??
    // An address nobody confirmed may have been signed up by someone else.
    (byEmail?.email_confirmed_at && fits(byEmail, proven) ? byEmail : null);
  if (user) {
    const fill = profile.email && !byEmail && (user.email ?? "").endsWith(PLACEHOLDER);
    return saveLogin(
      admin,
      user,
      profile,
      fill ? { email: profile.email!, email_confirm: true } : {},
    );
  }
  const { data: settings } = await admin
    .from("site_settings")
    .select("signups_enabled")
    .eq("id", 1)
    .maybeSingle();
  if ((settings as { signups_enabled?: boolean } | null)?.signups_enabled === false)
    throw new Error("New accounts are paused right now. Check back soon.");
  const email =
    profile.email && !byEmail
      ? profile.email
      : `${profile.provider}-${profile.providerId}${PLACEHOLDER}`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: metadataFor(profile),
  });
  if (error || !data.user)
    throw new Error(error?.message ?? "Your account could not be created. Try again.");
  return saveLogin(admin, data.user, profile);
}

/**
 * Whether `other` may move into this person's account. A PIN or a suspension would be skipped, and
 * an account whose second login is someone else's isn't theirs, so those are refused.
 */
async function checkMerge(other: AuthUser, provider: Provider, partnerId: string | null) {
  const partner: Provider = provider === "discord" ? "roblox" : "discord";
  const linked = trustedIds(other)[partner];
  if (linked && linked !== partnerId)
    throw new Error(
      `That ${label(provider)} account is already linked to a different ${label(partner)} account. Use the pair that belongs together.`,
    );
  if (activeSuspension(readModeration(other.app_metadata)))
    throw new Error(`The Mantra account for that ${label(provider)} login is suspended.`);
  if (await hasPin(other.id))
    throw new Error(
      `That ${label(provider)} login already has a Mantra account with a PIN. Sign out, then log in with ${label(provider)} instead.`,
    );
}

async function linkProviderToUser(uid: string, profile: OAuthProfile) {
  const admin = service();
  const { data, error } = await admin.auth.admin.getUserById(uid);
  if (error || !data.user) throw new Error("Please sign in again.");
  const other = await findUserByLogin(admin, profile.provider, profile.providerId, uid);
  if (other) {
    const partner = profile.provider === "discord" ? "roblox" : "discord";
    await checkMerge(other, profile.provider, trustedIds(data.user)[partner]);
    await mergeAccountInto(admin, other, uid, profile.provider);
  }
  await saveLogin(admin, data.user, profile);
}

/**
 * Signed out and logging in with one provider: find the account that already has the other one,
 * through the Discord <-> Roblox link the bot's /verify saved.
 */
async function findUserThroughOtherProvider(admin: Admin, profile: OAuthProfile) {
  const q = admin.from("verified_accounts").select("discord_id, roblox_user_id, user_id");
  const { data } = await (
    profile.provider === "discord"
      ? q.eq("discord_id", profile.providerId)
      : q.eq("roblox_user_id", Number(profile.providerId))
  ).limit(1);
  const link = (data ?? [])[0] as
    { discord_id: string; roblox_user_id: number; user_id: string | null } | undefined;
  if (!link) return null;
  if (link.user_id) {
    const { data: byId } = await admin.auth.admin.getUserById(link.user_id);
    if (byId?.user) return byId.user;
  }
  return profile.provider === "discord"
    ? findUserByLogin(admin, "roblox", String(link.roblox_user_id))
    : findUserByLogin(admin, "discord", link.discord_id);
}

/** When an account has both Discord and Roblox, record the link so the bot treats it as verified. */
async function saveVerifiedLink(admin: Admin, uid: string, meta: Record<string, unknown>) {
  const discordId = meta["discord_id"];
  const robloxId = meta["roblox_id"];
  if (typeof discordId !== "string" || !robloxId) return;
  const { error } = await admin.from("verified_accounts").upsert(
    {
      discord_id: discordId,
      roblox_user_id: Number(robloxId),
      roblox_username: String(meta["roblox_username"] ?? meta["roblox_name"] ?? "Unknown"),
      user_id: uid,
      method: "oauth",
      verified_at: new Date().toISOString(),
    },
    { onConflict: "discord_id" },
  );
  if (error) console.error("[oauth] verified link failed:", error.message);
}

/**
 * Two accounts for one person: move what the other account owns into `uid`, then take the
 * provider off the other account so that login always lands on `uid` from now on.
 */
async function mergeAccountInto(admin: Admin, other: AuthUser, uid: string, provider: Provider) {
  await admin.from("workspaces").update({ owner_id: uid }).eq("owner_id", other.id);
  const { data: memberships } = await admin
    .from("workspace_members")
    .select("workspace_id, role")
    .eq("user_id", other.id);
  const rank: Record<string, number> = { staff: 1, manager: 2, admin: 3, owner: 4 };
  for (const m of (memberships ?? []) as { workspace_id: string; role: string }[]) {
    const { data: mine } = await admin
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", m.workspace_id)
      .eq("user_id", uid)
      .maybeSingle();
    const current = (mine as { role: string } | null)?.role;
    if (!current) {
      await admin
        .from("workspace_members")
        .insert({ workspace_id: m.workspace_id, user_id: uid, role: m.role });
    } else if ((rank[m.role] ?? 0) > (rank[current] ?? 0)) {
      await admin
        .from("workspace_members")
        .update({ role: m.role })
        .eq("workspace_id", m.workspace_id)
        .eq("user_id", uid);
    }
  }
  await admin.from("workspace_members").delete().eq("user_id", other.id);
  for (const table of ["platform_admins", "site_staff"]) {
    const { data: row } = await admin.from(table).select("*").eq("user_id", other.id).maybeSingle();
    if (!row) continue;
    const { data: mine } = await admin
      .from(table)
      .select("user_id")
      .eq("user_id", uid)
      .maybeSingle();
    if (!mine) await admin.from(table).insert({ ...(row as object), user_id: uid });
    await admin.from(table).delete().eq("user_id", other.id);
  }
  await admin.from("verified_accounts").update({ user_id: uid }).eq("user_id", other.id);
  // Set to null, not left out: Supabase keeps every key it isn't told about.
  const { error } = await admin.auth.admin.updateUserById(other.id, {
    user_metadata: {
      ...(other.user_metadata ?? {}),
      [`${provider}_id`]: null,
      [`${provider}_name`]: null,
      provider_id: null,
      merged_into: uid,
    },
    app_metadata: {
      ...(other.app_metadata ?? {}),
      [LINKS_KEY]: { ...readLinks(other.app_metadata), [provider]: null },
    },
  });
  if (error) throw new Error("Your older account could not be moved over. Try again.");
}

// ---------------------------------------------------------------------------------------------
// Two-step sign-in. Every login needs both Roblox and Discord, then the PIN if the account has
// one. Until all of that is done the browser only holds a short-lived "pending" cookie, which
// no server function accepts as a session.
// ---------------------------------------------------------------------------------------------

const PENDING_COOKIE = "mantra_pending";
const PENDING_MINUTES = 15;

type PendingLogin =
  | { step: "second"; first: OAuthProfile; next: string; exp: number }
  | { step: "pin"; uid: string; provider: Provider; next: string; name: string; exp: number }
  // Signed in with email, now connecting both. Nothing is saved until both have answered.
  | { step: "email"; uid: string; first: OAuthProfile | null; next: string; exp: number };

export type PendingLoginInfo =
  | {
      step: "second";
      done: Provider;
      need: Provider;
      name: string;
      avatarUrl: string | null;
      next: string;
    }
  | { step: "pin"; name: string; next: string };

async function pendingCookie(value: PendingLogin, request: Request) {
  return cookie(PENDING_COOKIE, await signPayload("pending", value), PENDING_MINUTES * 60, request);
}

export function clearPendingCookieHeader(request: Request) {
  return cookie(PENDING_COOKIE, "", 0, request);
}

async function readPending(request: Request) {
  return verifyPayload<PendingLogin>("pending", parseCookies(request)[PENDING_COOKIE]);
}

/** What the sign-in page should ask for next, if a sign-in is half done. */
export async function getPendingLogin(request: Request): Promise<PendingLoginInfo | null> {
  const p = await readPending(request);
  // Email accounts finish connecting on their own screen, not the sign-in page.
  if (!p || p.step === "email") return null;
  if (p.step === "second") {
    return {
      step: "second",
      done: p.first.provider,
      need: p.first.provider === "discord" ? "roblox" : "discord",
      name: p.first.displayName || p.first.username,
      avatarUrl: p.first.avatarUrl,
      next: p.next,
    };
  }
  return { step: "pin", name: p.name, next: p.next };
}

/** The account waiting for its PIN, if the browser is at the PIN step. */
export async function pendingPinLogin(request: Request) {
  const p = await readPending(request);
  return p?.step === "pin" ? p : null;
}

const label = (p: Provider) => (p === "discord" ? "Discord" : "Roblox");

/**
 * Both providers are in: find the one account they belong to (or make it), refusing a pair that
 * is linked to someone else.
 */
async function accountForPair(a: OAuthProfile, b: OAuthProfile) {
  const admin = service();
  const discord = a.provider === "discord" ? a : b;
  const roblox = a.provider === "roblox" ? a : b;
  const byDiscord = await findUserByLogin(admin, "discord", discord.providerId);
  const byRoblox = await findUserByLogin(admin, "roblox", roblox.providerId);
  const metaOf = (u: AuthUser | null) => (u?.user_metadata ?? {}) as Record<string, unknown>;
  const linkedRoblox = trustedIds(byDiscord).roblox;
  if (linkedRoblox && linkedRoblox !== roblox.providerId) {
    const who = metaOf(byDiscord)["roblox_username"];
    throw new Error(
      `That Discord account is linked to a different Roblox account${who ? ` (@${String(who)})` : ""}. Log in with that one.`,
    );
  }
  const linkedDiscord = trustedIds(byRoblox).discord;
  if (linkedDiscord && linkedDiscord !== discord.providerId) {
    const who = metaOf(byRoblox)["discord_name"];
    throw new Error(
      `That Roblox account is linked to a different Discord account${who ? ` (${String(who)})` : ""}. Log in with that one.`,
    );
  }
  // Start from whichever half already has an account, then add the other half to it. With two,
  // the one with a PIN stays, so its PIN is still asked for.
  const keepRoblox =
    byRoblox && (!byDiscord || (byDiscord.id !== byRoblox.id && (await hasPin(byRoblox.id))));
  const start = keepRoblox ? roblox : byDiscord ? discord : a;
  const other = start === discord ? roblox : discord;
  const user = await findOrCreateUser(start, other);
  await linkProviderToUser(user.id, other);
  return user.id;
}

// ---------------------------------------------------------------------------------------------
// Email accounts: connecting Roblox and Discord is part of signing in
// ---------------------------------------------------------------------------------------------

/** Whether an email account still has to connect them. Off while either login isn't set up. */
export function mustConnect(appMetadata: unknown) {
  const ready =
    !!discordConfig().clientSecret && !!robloxConfig().clientId && !!robloxConfig().clientSecret;
  return ready && !hasBoth(appMetadata);
}

/** Remembers which email account is connecting, keeping a half that is already done. */
export async function emailConnectCookie(request: Request, uid: string, next: string) {
  const p = await readPending(request);
  return pendingCookie(
    {
      step: "email",
      uid,
      first: p?.step === "email" && p.uid === uid ? p.first : null,
      next: safeNext(next, "/dashboard"),
      exp: Date.now() + PENDING_MINUTES * 60000,
    },
    request,
  );
}

/** The half this email account has already connected, if any. */
export async function emailConnectState(request: Request, uid: string) {
  const p = await readPending(request);
  if (p?.step !== "email" || p.uid !== uid || !p.first) return null;
  return { provider: p.first.provider, name: p.first.displayName || p.first.username };
}

/**
 * Both are proven, so whoever holds them may use any account they already had: it moves into
 * this one. Accounts with a PIN or a suspension are left alone, as this would skip both.
 */
async function connectEmailAccount(uid: string, a: OAuthProfile, b: OAuthProfile) {
  const admin = service();
  const discord = a.provider === "discord" ? a : b;
  const roblox = a.provider === "roblox" ? a : b;
  const { data: mine, error } = await admin.auth.admin.getUserById(uid);
  if (error || !mine.user) throw new Error("Please sign in again.");
  const pairs = [
    [discord, roblox],
    [roblox, discord],
  ] as const;
  // Check everything first, so a refusal leaves every account as it was.
  for (const [p, partner] of pairs) {
    const other = await findUserByLogin(admin, p.provider, p.providerId, uid);
    if (!other) continue;
    await checkMerge(other, p.provider, partner.providerId);
  }
  for (const [p] of pairs) {
    const other = await findUserByLogin(admin, p.provider, p.providerId, uid);
    if (other) await mergeAccountInto(admin, other, uid, p.provider);
  }
  const meta = (mine.user.user_metadata ?? {}) as Record<string, unknown>;
  const name = typeof meta["full_name"] === "string" ? meta["full_name"].trim() : "";
  const shown = { ...roblox, displayName: name || roblox.displayName };
  const merged = { ...meta, ...metadataFor(discord), ...metadataFor(shown), merged_into: null };
  const links = { discord: discord.providerId, roblox: roblox.providerId };
  const { error: upError } = await admin.auth.admin.updateUserById(uid, {
    user_metadata: merged,
    app_metadata: linksInto(mine.user.app_metadata, links, merged),
  });
  if (upError) throw new Error("Your account could not be updated. Try again.");
  await updateProfileRow(admin, uid, shown);
  await saveVerifiedLink(admin, uid, merged);
}

/** Adds a message for the connect screen to the page it sits on. */
function withParam(path: string, key: string, value: string) {
  const url = new URL(path, "http://mantra.local");
  url.searchParams.set(key, value);
  return url.pathname + url.search + url.hash;
}

/** A provider answered while an email account is connecting. */
async function continueEmailConnect(
  request: Request,
  pending: Extract<PendingLogin, { step: "email" }>,
  profile: OAuthProfile,
) {
  const clearOAuth = cookie(OAUTH_COOKIE, "", 0, request);
  const { first, uid, next } = pending;
  if (!first || first.provider === profile.provider) {
    const token = await pendingCookie(
      { ...pending, first: profile, exp: Date.now() + PENDING_MINUTES * 60000 },
      request,
    );
    return redirect(next, [clearOAuth, token]);
  }
  try {
    await connectEmailAccount(uid, first, profile);
  } catch (e) {
    // Start both again: one of the two is the wrong account.
    const message = e instanceof Error ? e.message : "That didn't work. Try again.";
    return redirect(withParam(next, "connect_error", message), [
      clearOAuth,
      clearPendingCookieHeader(request),
    ]);
  }
  return finishLogin(request, uid, profile.provider, next, first.displayName || first.username);
}

/** Called once a provider has answered during a normal (not linking) sign-in. */
async function continueLogin(request: Request, profile: OAuthProfile, next: string) {
  const clearOAuth = cookie(OAUTH_COOKIE, "", 0, request);
  const pending = await readPending(request);
  if (pending?.step === "email") return continueEmailConnect(request, pending, profile);
  const first = pending?.step === "second" ? pending.first : null;
  if (!first || first.provider === profile.provider) {
    // First half. Remember who they are and ask for the other provider.
    const token = await pendingCookie(
      { step: "second", first: profile, next, exp: Date.now() + PENDING_MINUTES * 60000 },
      request,
    );
    const q = new URLSearchParams({ step: "connect", next });
    return redirect(`/auth?${q.toString()}`, [clearOAuth, token]);
  }
  const uid = await accountForPair(first, profile);
  return finishLogin(request, uid, profile.provider, next, first.displayName || first.username);
}

/** Everything is proven: ask for the PIN if there is one, otherwise sign them in. */
async function finishLogin(
  request: Request,
  uid: string,
  provider: Provider,
  next: string,
  name: string,
) {
  const clearOAuth = cookie(OAUTH_COOKIE, "", 0, request);
  if (await hasPin(uid)) {
    const token = await pendingCookie(
      {
        step: "pin",
        uid,
        provider,
        next,
        name,
        exp: Date.now() + PENDING_MINUTES * 60000,
      },
      request,
    );
    const q = new URLSearchParams({ step: "pin", next });
    return redirect(`/auth?${q.toString()}`, [clearOAuth, token]);
  }
  return redirect(next, [
    clearOAuth,
    clearPendingCookieHeader(request),
    await sessionCookieHeader(uid, provider, request),
  ]);
}

export { label as providerLabel };

// ---------------------------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------------------------

async function startOAuth(request: Request, provider: Provider) {
  const url = new URL(request.url);
  const next = safeNext(url.searchParams.get("next"), "/dashboard");
  const link = url.searchParams.get("link") === "1";
  const fail = (message: string) => redirect(`/auth?error=${encodeURIComponent(message)}`);
  const redirectUri = callbackUrl(request, provider);
  const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
  let authorize: string;
  if (provider === "discord") {
    const { clientId } = discordConfig();
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: "code",
      redirect_uri: redirectUri,
      scope: "identify email",
      state,
      prompt: "consent",
    });
    authorize = `https://discord.com/oauth2/authorize?${params.toString()}`;
  } else {
    const { clientId, clientSecret } = robloxConfig();
    if (!clientId || !clientSecret) {
      return fail(
        "Roblox login is not set up yet. Add ROBLOX_CLIENT_ID and ROBLOX_CLIENT_SECRET on the server.",
      );
    }
    const nonce = b64url(crypto.getRandomValues(new Uint8Array(16)));
    const params = new URLSearchParams({
      client_id: clientId,
      response_type: "code",
      redirect_uri: redirectUri,
      scope: "openid profile",
      state,
      nonce,
    });
    authorize = `https://apis.roblox.com/oauth/v1/authorize?${params.toString()}`;
  }
  const stateToken = await signPayload("oauth", {
    state,
    provider,
    next,
    link,
    exp: Date.now() + 10 * 60000,
  });
  return redirect(authorize, [cookie(OAUTH_COOKIE, stateToken, 600, request)]);
}

async function finishOAuth(request: Request, provider: Provider) {
  const url = new URL(request.url);
  const cookies = parseCookies(request);
  const stateData = await verifyPayload<{
    state: string;
    provider: Provider;
    next: string;
    link: boolean;
    exp: number;
  }>("oauth", cookies[OAUTH_COOKIE]);
  const clearOAuth = cookie(OAUTH_COOKIE, "", 0, request);
  const connecting = await readPending(request);
  const fail = (message: string) =>
    redirect(
      connecting?.step === "email"
        ? withParam(connecting.next, "connect_error", message)
        : `/auth?error=${encodeURIComponent(message)}`,
      [clearOAuth],
    );
  const providerError = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (providerError) return fail(providerError);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (
    !code ||
    !state ||
    !stateData ||
    stateData.state !== state ||
    stateData.provider !== provider
  ) {
    return fail("That sign-in link expired. Try again.");
  }
  let profile: OAuthProfile;
  try {
    profile =
      provider === "discord"
        ? await fetchDiscordProfile(request, code)
        : await fetchRobloxProfile(request, code);
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Sign-in failed. Try again.");
  }
  // Only a session that still counts right now may have a login added to it.
  const cookieSession = await getSessionFromRequest(request);
  const signedInAs = cookieSession ? await loadSessionUser(cookieSession).catch(() => null) : null;
  if (signedInAs?.suspension) return fail("Your Mantra account is suspended.");
  const session = signedInAs ? cookieSession : null;
  const currentUid = session?.uid ?? null;
  if (stateData.link && !currentUid) return fail("Sign in again, then connect that account.");
  let linkUid = stateData.link ? currentUid : null;
  if (!linkUid && currentUid) {
    // Already signed in with the other provider: add this one to the same account.
    const { data: current } = await service().auth.admin.getUserById(currentUid);
    const existing = trustedIds(current?.user)[provider];
    if (current?.user && (!existing || existing === profile.providerId)) linkUid = currentUid;
  }
  try {
    if (linkUid) {
      await linkProviderToUser(linkUid, profile);
      const next = safeNext(stateData.next, "/verify");
      return redirect(next, [
        clearOAuth,
        await sessionCookieHeader(linkUid, session?.provider ?? provider, request),
      ]);
    }
    return await continueLogin(request, profile, safeNext(stateData.next, "/dashboard"));
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Sign-in failed. Try again.");
  }
}

/** Handles the first-party OAuth routes. Returns null for every other request. */
export async function handleOAuthRequest(request: Request): Promise<Response | null> {
  const path = new URL(request.url).pathname;
  if (path === "/auth/discord" || path === "/auth/roblox") {
    return startOAuth(request, path.endsWith("discord") ? "discord" : "roblox");
  }
  if (path === "/auth/discord/callback" || path === "/auth/roblox/callback") {
    return finishOAuth(request, path.includes("discord") ? "discord" : "roblox");
  }
  if (path === "/auth/logout") {
    // Another website can't sign people out by sending them here.
    if (request.headers.get("sec-fetch-site") === "cross-site") return redirect("/");
    return redirect("/", [clearSessionCookieHeader(request), clearPendingCookieHeader(request)]);
  }
  return null;
}
