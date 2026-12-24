import { accountCard } from "./account-card.server";
import { siteRanksOf } from "./access.server";
import { DEFAULT_AGREEMENT, type AgreementDoc } from "./agreements";
import { fail, type Db } from "./people.server";
import { RANK_KEYS, widestRole, type SiteRank } from "./site-ranks";

// Helpers behind the team agreement, also used when someone passes their training.

export async function notify(db: Db, userIds: string[], title: string, body: string, link: string) {
  if (!userIds.length) return;
  // Good to know, but never a reason for the rest to fail.
  await db
    .from("notifications")
    .insert(userIds.map((user_id) => ({ user_id, kind: "info", title, body, link })));
}

export async function notifyAdmins(db: Db, title: string, body: string, link: string) {
  const { data } = await db.from("platform_admins").select("user_id");
  const ids = ((data ?? []) as unknown as { user_id: string }[]).map((a) => a.user_id);
  await notify(db, ids, title, body, link);
}

/** The newest version, or the built-in one while nobody has saved another. */
export async function currentAgreement(db: Db): Promise<AgreementDoc> {
  const { data, error } = await db
    .from("team_agreement_docs")
    .select("version, title, body")
    .order("version", { ascending: false })
    .limit(1);
  if (error) fail(error, "The agreement could not be loaded.");
  return (data as unknown as AgreementDoc[])[0] ?? DEFAULT_AGREEMENT;
}

/** Stops early, with a clear message, when the database doesn't have agreements yet. */
export async function agreementsReady(db: Db) {
  const { error } = await db.from("team_agreements").select("id").limit(1);
  if (error) fail(error);
}

/**
 * Asks someone to sign. The bot sends the message: it picks up rows with "tell" filled in.
 * A rank in rankAfter is given the moment they sign.
 */
export async function askToSign(
  db: Db,
  who: {
    userId: string;
    role: string;
    interviewId?: string;
    rankAfter?: SiteRank | null;
  },
  by: { id: string; name: string },
) {
  const [card, linked] = await Promise.all([
    accountCard(who.userId),
    db.from("verified_accounts").select("discord_id").eq("user_id", who.userId).limit(1),
  ]);
  if (linked.error) fail(linked.error);
  const discord =
    (linked.data as unknown as { discord_id: string | null }[])[0]?.discord_id ?? null;
  const row = {
    role: who.role.slice(0, 120),
    interview_id: who.interviewId ?? null,
    rank_after: who.rankAfter ?? null,
    asked_by: by.id,
    asked_by_name: by.name,
    discord_id: discord,
    tell: discord ? "ask" : null,
    dm_state: discord ? "waiting" : "none",
  };
  const { error } = await db.from("team_agreements").insert({
    ...row,
    user_id: who.userId,
    name: card.name.slice(0, 60),
    avatar_url: card.avatar_url,
    status: "waiting",
  });
  if (error?.code === "23505") {
    // They already have one open, so that one now counts for this role.
    const again = await db
      .from("team_agreements")
      .update(row)
      .eq("user_id", who.userId)
      .eq("status", "waiting");
    if (again.error) fail(again.error);
  } else if (error) fail(error, `${card.name} could not be asked to sign. Try again.`);
  await notify(
    db,
    [who.userId],
    "Sign your team agreement",
    "You need to sign it before you can work on the Mantra team. Read it, then sign at the bottom.",
    "/agreement",
  );
}

/** Gives the rank an admin picked when they passed this person. */
export async function giveRank(db: Db, userId: string, rank: SiteRank, by: string | null) {
  const has = await siteRanksOf(db, userId);
  if (has.includes(rank)) return;
  const ranks = RANK_KEYS.filter((r) => r !== "admin" && (r === rank || has.includes(r)));
  const { error } = await db
    .from("site_staff")
    .upsert(
      { user_id: userId, role: widestRole(ranks), ranks, added_by: by },
      { onConflict: "user_id" },
    );
  if (error) fail(error);
}
