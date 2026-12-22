// The Mantra team's ranks (the people who run the site, not a workspace's own staff).
// The database keeps the wide role (staff, moderator, admin) that older checks use, plus the
// exact rank. Shared by the server checks and the portals.

export type SiteRoleName = "admin" | "moderator" | "staff";

export type SiteRank =
  | "junior_staff"
  | "staff"
  | "senior_staff"
  | "staffing_lead"
  | "junior_moderator"
  | "moderator"
  | "senior_moderator"
  | "moderation_lead"
  | "admin";

/** One thing a rank can do. */
export type SiteCan =
  | "tickets" // read and answer support tickets
  | "solve" // close tickets, and handle messages from people who aren't logged in
  | "inquiries" // people asking about Pro or Ultra
  | "look" // see cases, flags, accounts and workspaces, and warn accounts
  | "decide" // approve, decline, suspend, and post Mantra updates
  | "banners" // banners on everyone's dashboard
  | "ranks" // give out ranks below their own
  | "admin";

const STAFF: SiteCan[] = ["tickets", "solve"];
const MODERATOR: SiteCan[] = [...STAFF, "look", "decide"];

/** Lowest first within each team. */
export const SITE_RANKS: {
  key: SiteRank;
  label: string;
  role: SiteRoleName;
  text: string;
  can: SiteCan[];
}[] = [
  {
    key: "junior_staff",
    label: "Junior Staff",
    role: "staff",
    text: "Answers support tickets",
    can: ["tickets"],
  },
  {
    key: "staff",
    label: "Staff",
    role: "staff",
    text: "Also marks tickets solved and answers people by email",
    can: STAFF,
  },
  {
    key: "senior_staff",
    label: "Senior Staff",
    role: "staff",
    text: "Also answers people asking about Pro and Ultra",
    can: [...STAFF, "inquiries"],
  },
  {
    key: "staffing_lead",
    label: "Staffing Lead",
    role: "staff",
    text: "Also adds, promotes and removes staff",
    can: [...STAFF, "inquiries", "ranks"],
  },
  {
    key: "junior_moderator",
    label: "Junior Moderator",
    role: "moderator",
    text: "Answers tickets, sees cases and reports, and warns accounts",
    can: [...STAFF, "look"],
  },
  {
    key: "moderator",
    label: "Moderator",
    role: "moderator",
    text: "Also approves or declines cases, and suspends accounts and workspaces",
    can: MODERATOR,
  },
  {
    key: "senior_moderator",
    label: "Senior Moderator",
    role: "moderator",
    text: "Also puts banners on everyone's dashboard",
    can: [...MODERATOR, "banners"],
  },
  {
    key: "moderation_lead",
    label: "Moderation Lead",
    role: "moderator",
    text: "Also adds, promotes and removes moderators",
    can: [...MODERATOR, "banners", "ranks"],
  },
  {
    key: "admin",
    label: "Admin",
    role: "admin",
    text: "Everything, including settings, plans and every rank",
    can: [...MODERATOR, "inquiries", "banners", "ranks", "admin"],
  },
];

const BY_KEY = new Map(SITE_RANKS.map((r) => [r.key as string, r]));
export const RANK_KEYS = SITE_RANKS.map((r) => r.key) as [SiteRank, ...SiteRank[]];

export const siteRankInfo = (rank: SiteRank) => BY_KEY.get(rank)!;

/** "Senior Staff and Moderator" */
export const rankNames = (ranks: readonly SiteRank[]) =>
  ranks
    .map((r) => siteRankInfo(r).label)
    .join(", ")
    .replace(/, ([^,]*)$/, " and $1");

/** The widest role among someone's ranks, which is what the older checks go by. */
export function widestRole(ranks: readonly SiteRank[]): SiteRoleName | null {
  const roles = ranks.map((r) => siteRankInfo(r).role);
  return (["admin", "moderator", "staff"] as const).find((r) => roles.includes(r)) ?? null;
}

export type StaffRow = {
  role?: string | null;
  rank?: string | null;
  ranks?: string[] | null;
};

/**
 * The ranks in a site_staff row, lowest first. Rows from before ranks existed, or changed by
 * something that only knows the wide role, count as plain Staff or Moderator. "rank" is the
 * single rank from the v13 update; v14 moved it into "ranks".
 */
export function ranksFromRow(row: StaffRow | null | undefined): SiteRank[] {
  if (row?.role !== "staff" && row?.role !== "moderator") return [];
  const saved = row.ranks?.length ? row.ranks : [row.rank ?? ""];
  const ranks = RANK_KEYS.filter((r) => r !== "admin" && saved.includes(r));
  return widestRole(ranks) === row.role ? ranks : [row.role];
}

/** People with several ranks can do everything their ranks allow together. */
export const siteCan = (ranks: readonly SiteRank[], what: SiteCan) =>
  ranks.some((r) => siteRankInfo(r).can.includes(what));

/** Ranks this person can give out: admins all of them, leads the ones below them on their team. */
export function ranksToGive(mine: readonly SiteRank[]): SiteRank[] {
  if (mine.includes("admin")) return RANK_KEYS;
  const teams = mine
    .map((r) => siteRankInfo(r))
    .filter((r) => r.can.includes("ranks"))
    .map((r) => r.role);
  return SITE_RANKS.filter((r) => teams.includes(r.role) && !r.can.includes("ranks")).map(
    (r) => r.key,
  );
}

/** May someone with these ranks give `rank` to, or take it from, a person who has `theirs`? */
export const canChangeRank = (
  mine: readonly SiteRank[],
  theirs: readonly SiteRank[],
  rank: SiteRank,
) => ranksToGive(mine).includes(rank) && (mine.includes("admin") || !theirs.includes("admin"));
