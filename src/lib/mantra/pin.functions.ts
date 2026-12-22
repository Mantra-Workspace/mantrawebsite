import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { requireMantraAuth, requireMantraAuthBeforePin } from "../mantra-auth.server";
import { requireSiteRole, siteRoleOf } from "./access.server";
import { hasLocalSessionCookie } from "./local-dev.server";
import { endAllSessions, sessionCookieHeader } from "./oauth.server";
import { checkPin, deletePin, hasPin, pinLockedUntil, pinProblem, savePin } from "./pin.server";

// Optional sign-in PINs for the Mantra team (staff, moderators, admins) and workspace owners.

const pin = z.string().regex(/^\d{4,8}$/, "Use 4 to 8 numbers.");

/** Gives this browser a new session of our own, for example after all others were ended. */
async function keepThisBrowser(ctx: {
  userId: string;
  user: { identities: { provider: string }[] };
}) {
  const provider = ctx.user.identities.some((i) => i.provider === "discord") ? "discord" : "roblox";
  setResponseHeader("Set-Cookie", await sessionCookieHeader(ctx.userId, provider, getRequest()));
}

async function eligibility(ctx: { supabase: Parameters<typeof siteRoleOf>[0]; userId: string }) {
  const siteRole = await siteRoleOf(ctx.supabase, ctx.userId);
  const { count } = await ctx.supabase
    .from("workspaces")
    .select("id", { count: "exact", head: true })
    .eq("owner_id", ctx.userId);
  const owner = (count ?? 0) > 0;
  return { siteRole, owner, eligible: !!siteRole || owner };
}

export const getPinStatus = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const e = await eligibility(context);
    return {
      hasPin: await hasPin(context.userId),
      lockedUntil: await pinLockedUntil(context.userId),
      eligible: e.eligible,
      siteRole: e.siteRole,
      owner: e.owner,
    };
  });

export const setAccountPin = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ current: pin.optional(), pin }))
  .handler(async ({ context, data }) => {
    const e = await eligibility(context);
    if (!e.eligible) throw new Error("PINs are for workspace owners and the Mantra team.");
    if (await hasPin(context.userId)) {
      if (!data.current) throw new Error("Enter your current PIN first.");
      const r = await checkPin(context.userId, data.current);
      if (!r.ok) throw new Error(r.error ?? "That PIN isn't right.");
    }
    const problem = pinProblem(data.pin);
    if (problem) throw new Error(problem);
    await savePin(context.userId, data.pin);
    // Whoever was already signed in somewhere else never typed this PIN.
    if (!hasLocalSessionCookie()) {
      await endAllSessions(context.userId);
      await keepThisBrowser(context);
    }
    return { ok: true };
  });

export const removeAccountPin = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ current: pin }))
  .handler(async ({ context, data }) => {
    const r = await checkPin(context.userId, data.current);
    if (!r.ok) throw new Error(r.error ?? "That PIN isn't right.");
    await deletePin(context.userId);
    return { ok: true };
  });

/** For "I forgot my PIN" tickets: an admin clears it so the person can sign in and set a new one. */
export const adminResetPin = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userId: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    await deletePin(data.userId);
    if (!hasLocalSessionCookie()) await endAllSessions(data.userId);
    return { ok: true };
  });

/** Signs the account out everywhere except in this browser. */
export const signOutEverywhere = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    if (hasLocalSessionCookie()) return { ok: true };
    await endAllSessions(context.userId);
    await keepThisBrowser(context);
    return { ok: true };
  });

/** Whether an email sign-in still has to enter a PIN. */
export const emailPinNeeded = createServerFn({ method: "GET" })
  .middleware([requireMantraAuthBeforePin])
  .handler(async ({ context }) => ({ needed: context.pinNeeded }));

/**
 * The PIN check after an email sign-in. Discord and Roblox sign-ins ask for the PIN before a
 * session exists; email sign-ins get theirs from Supabase first. Until the PIN is right every
 * other server function refuses that session, and then this browser gets a session of our own.
 */
export const verifyMyPin = createServerFn({ method: "POST" })
  .middleware([requireMantraAuthBeforePin])
  .inputValidator(z.object({ pin }))
  .handler(async ({ context, data }) => {
    if (!context.pinNeeded) return { ok: true };
    const r = await checkPin(context.userId, data.pin);
    if (!r.ok) throw new Error(r.error ?? "That PIN isn't right.");
    await keepThisBrowser(context);
    return { ok: true };
  });
