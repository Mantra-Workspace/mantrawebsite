import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requireSiteRole, siteRoleOf } from "./access.server";
import { checkPin, deletePin, hasPin, pinLockedUntil, pinProblem, savePin } from "./pin.server";

// Optional sign-in PINs for the Mantra team (staff, moderators, admins) and workspace owners.

const pin = z.string().regex(/^\d{4,8}$/, "Use 4 to 8 numbers.");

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
    return { ok: true };
  });

/**
 * The PIN check after an email sign-in. Discord and Roblox sign-ins ask for the PIN before a
 * session exists; email sign-ins get their session from Supabase first, so the sign-in page
 * asks for the PIN straight after and signs out again if it isn't entered.
 */
export const verifyMyPin = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ pin }))
  .handler(async ({ context, data }) => {
    const r = await checkPin(context.userId, data.pin);
    if (!r.ok) throw new Error(r.error ?? "That PIN isn't right.");
    return { ok: true };
  });
