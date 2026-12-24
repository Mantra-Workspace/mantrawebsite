import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requireSiteRole, siteRanksOf } from "./access.server";
import { accountCard } from "./account-card.server";
import {
  agreementsReady,
  askToSign,
  currentAgreement,
  giveRank,
  notify,
  notifyAdmins,
} from "./agreements.server";
import { isDrawn, PAD, TICKS, type AgreementStatus, type Signature } from "./agreements";
import { fail, type Db } from "./people.server";
import { serviceClient } from "./service.server";
import { rankNames, ranksFromRow, siteRankInfo, type SiteRank, type StaffRow } from "./site-ranks";

// The Mantra team agreement. Admins write it, ask people to sign and see who did.
// Everyone else only ever reaches their own.

const id = z.string().uuid();

export interface AgreementRow {
  id: string;
  user_id: string;
  name: string;
  avatar_url: string | null;
  role: string;
  status: AgreementStatus;
  rank_after: SiteRank | null;
  asked_by_name: string | null;
  version: number | null;
  answered_at: string | null;
  dm_state: "waiting" | "sent" | "closed" | "none";
  created_at: string;
}
/** A signed copy, exactly as it was when they signed. */
export interface SignedAgreement extends AgreementRow {
  title: string;
  body: string;
  signed_name: string;
  signature: Signature;
  ticks: string[];
}
const LIST =
  "id, user_id, name, avatar_url, role, status, rank_after, asked_by_name, version, answered_at, dm_state, created_at";

// ------------------------------------------------------------------------------- admins
export const adminAgreements = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    const [rows, doc, staff] = await Promise.all([
      db.from("team_agreements").select(LIST).order("created_at", { ascending: false }).limit(1000),
      currentAgreement(db),
      db.from("site_staff").select("*"),
    ]);
    if (rows.error) fail(rows.error, "The agreements could not be loaded.");
    if (staff.error) fail(staff.error, "The team could not be loaded.");
    const agreements = rows.data as unknown as AgreementRow[];
    const asked = new Set(agreements.map((a) => a.user_id));
    const missing = (staff.data as unknown as (StaffRow & { user_id: string })[]).filter(
      (s) => !asked.has(s.user_id),
    );
    const names = missing.length
      ? await db
          .from("profiles")
          .select("id, display_name, roblox_username, avatar_url")
          .in(
            "id",
            missing.map((s) => s.user_id),
          )
      : { data: [], error: null };
    if (names.error) fail(names.error, "The team could not be loaded.");
    const people = new Map(
      (
        names.data as unknown as {
          id: string;
          display_name: string | null;
          roblox_username: string | null;
          avatar_url: string | null;
        }[]
      ).map((p) => [p.id, p]),
    );
    return {
      agreements,
      doc,
      notAsked: missing.map((s) => {
        const p = people.get(s.user_id);
        return {
          user_id: s.user_id,
          name: p?.display_name || p?.roblox_username || "No name yet",
          avatar_url: p?.avatar_url ?? null,
          role: rankNames(ranksFromRow(s)),
        };
      }),
    };
  });

export const adminSignedAgreement = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ agreementId: id }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const { data: row, error } = await serviceClient()
      .from("team_agreements")
      .select("*")
      .eq("id", data.agreementId)
      .eq("status", "signed")
      .maybeSingle();
    if (error) fail(error, "The signed copy could not be loaded.");
    if (!row) throw new Error("That signed copy doesn't exist anymore.");
    return row as unknown as SignedAgreement;
  });

export const adminAskToSign = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ userIds: z.array(id).min(1).max(50) }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    await agreementsReady(db);
    const by = { id: context.userId, name: (await accountCard(context.userId)).name };
    for (const userId of new Set(data.userIds)) {
      const [ranks, before] = await Promise.all([
        siteRanksOf(db, userId),
        db
          .from("team_agreements")
          .select("role, rank_after")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(1),
      ]);
      if (before.error) fail(before.error);
      const last = (before.data as unknown as Pick<AgreementRow, "role" | "rank_after">[])[0];
      await askToSign(
        db,
        {
          userId,
          role: last?.role ?? (rankNames(ranks) || "Team member"),
          // Someone who said no first still gets the rank they were passed for.
          rankAfter: last?.rank_after ?? null,
        },
        by,
      );
    }
    return { ok: true };
  });

export const adminChangeAgreement = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ agreementId: id, do: z.enum(["remind", "cancel"]) }))
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    const found = await db
      .from("team_agreements")
      .select("user_id, discord_id")
      .eq("id", data.agreementId)
      .eq("status", "waiting")
      .maybeSingle();
    if (found.error) fail(found.error);
    const row = found.data as { user_id: string; discord_id: string | null } | null;
    if (!row) throw new Error("They already answered. Have another look.");
    const change =
      data.do === "cancel"
        ? { status: "cancelled", tell: null, answered_at: new Date().toISOString() }
        : row.discord_id
          ? { tell: "remind", dm_state: "waiting" }
          : null;
    if (change) {
      const { error } = await db
        .from("team_agreements")
        .update(change)
        .eq("id", data.agreementId)
        .eq("status", "waiting");
      if (error) fail(error);
    }
    if (data.do === "remind")
      await notify(
        db,
        [row.user_id],
        "Your team agreement is still waiting",
        "You need to sign it before you can work on the Mantra team.",
        "/agreement",
      );
    return { ok: true };
  });

/** Every save is a new version, so signed copies always keep the text people agreed to. */
export const adminSaveAgreement = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      after: z.number().int().min(1),
      title: z.string().trim().min(1, "Give the agreement a title.").max(100),
      body: z.string().trim().min(1, "The agreement is still empty.").max(30000),
    }),
  )
  .handler(async ({ context, data }) => {
    await requireSiteRole(context.supabase, context.userId, "admin");
    const db = serviceClient();
    const now = await currentAgreement(db);
    const changed = "Someone else just saved a new version. Reload and check it first.";
    if (now.version !== data.after) throw new Error(changed);
    const { error } = await db.from("team_agreement_docs").insert({
      version: now.version + 1,
      title: data.title,
      body: data.body,
      created_by: context.userId,
    });
    if (error?.code === "23505") throw new Error(changed);
    if (error) fail(error, "The agreement could not be saved.");
    return { version: now.version + 1 };
  });

// ------------------------------------------------------------------- the person signing
async function waitingFor(db: Db, userId: string) {
  const { data, error } = await db
    .from("team_agreements")
    .select("id, role, rank_after, asked_by, asked_by_name, discord_id, name")
    .eq("user_id", userId)
    .eq("status", "waiting")
    .maybeSingle();
  if (error) fail(error, "Your agreement could not be loaded.");
  return data as
    | (Pick<AgreementRow, "id" | "role" | "rank_after" | "asked_by_name" | "name"> & {
        asked_by: string | null;
        discord_id: string | null;
      })
    | null;
}

/** For the dashboard and the portals: does this person still have to sign? */
export const myAgreementCard = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    try {
      const w = await waitingFor(serviceClient(), context.userId);
      return w && { role: w.role };
    } catch {
      return null;
    }
  });

export const myAgreement = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .handler(async ({ context }) => {
    const db = serviceClient();
    const waiting = await waitingFor(db, context.userId);
    if (waiting)
      return {
        waiting: { id: waiting.id, role: waiting.role, by: waiting.asked_by_name },
        doc: await currentAgreement(db),
        signed: null,
      };
    const { data, error } = await db
      .from("team_agreements")
      .select("*")
      .eq("user_id", context.userId)
      .eq("status", "signed")
      .order("answered_at", { ascending: false })
      .limit(1);
    if (error) fail(error, "Your agreement could not be loaded.");
    const signed = (data as unknown as SignedAgreement[])[0] ?? null;
    return { waiting: null, doc: null, signed };
  });

const signature = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("typed") }),
  z.object({
    kind: z.literal("drawn"),
    strokes: z
      .array(
        z
          .array(z.number().int().min(0).max(PAD.width))
          .min(2)
          .max(4000)
          .refine((s) => s.length % 2 === 0),
      )
      .max(200)
      .refine((all) => all.reduce((n, s) => n + s.length, 0) <= 12000, "That signature is too big.")
      .refine(isDrawn, "Draw your signature first."),
  }),
]);

export const signAgreement = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      agreementId: id,
      version: z.number().int(),
      name: z
        .string()
        .trim()
        .transform((v) => v.replace(/^@/, ""))
        .pipe(z.string().min(2, "Fill in your Discord username.").max(40)),
      signature,
      ticks: z.array(z.literal(true)).length(TICKS.length),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    const [row, doc] = await Promise.all([waitingFor(db, context.userId), currentAgreement(db)]);
    if (row?.id !== data.agreementId)
      throw new Error("There's nothing to sign here anymore. Reload the page.");
    if (doc.version !== data.version)
      throw new Error("The agreement was just changed. Reload the page and read the new version.");
    const { data: done, error } = await db
      .from("team_agreements")
      .update({
        status: "signed",
        version: doc.version,
        title: doc.title,
        body: doc.body,
        signed_name: data.name,
        signature: data.signature,
        ticks: TICKS,
        answered_at: new Date().toISOString(),
        tell: row.discord_id ? "signed" : null,
      })
      .eq("id", row.id)
      .eq("status", "waiting")
      .select("id");
    if (error) fail(error, "Your signature could not be saved. Try again.");
    if (!(done as unknown[]).length) throw new Error("This was already answered. Reload the page.");

    let problem = "";
    if (row.rank_after) {
      try {
        await giveRank(db, context.userId, row.rank_after, row.asked_by);
        await db.from("team_agreements").update({ rank_after: null }).eq("id", row.id);
      } catch {
        // The signature counts either way; an admin can give the rank by hand.
        problem = ` They didn't get ${siteRankInfo(row.rank_after).label} yet. Give it to them in Team ranks.`;
      }
    }
    await notifyAdmins(
      db,
      `${row.name} signed the team agreement`,
      `${row.role}. Their signed copy is in the Admin portal.${problem}`,
      "/admin?tab=agreements",
    );
    return { ok: true };
  });

export const declineAgreement = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ agreementId: id }))
  .handler(async ({ context, data }) => {
    const db = serviceClient();
    const { data: done, error } = await db
      .from("team_agreements")
      .update({ status: "declined", tell: null, answered_at: new Date().toISOString() })
      .eq("id", data.agreementId)
      .eq("user_id", context.userId)
      .eq("status", "waiting")
      .select("name, role");
    if (error) fail(error);
    const row = (done as unknown as Pick<AgreementRow, "name" | "role">[])[0];
    if (!row) throw new Error("This was already answered. Reload the page.");
    await notifyAdmins(
      db,
      `${row.name} didn't sign the team agreement`,
      `${row.role}. Talk to them, or take their role away.`,
      "/admin?tab=agreements",
    );
    return { ok: true };
  });
