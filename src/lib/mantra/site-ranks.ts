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

/**
 * The rank in a site_staff row. Rows from before ranks existed, or changed by something that
 * only knows the wide role, count as plain Staff or Moderator.
 */
export function rankFromRow(
  row: { role?: string | null; rank?: string | null } | null | undefined,
): SiteRank | null {
  if (row?.role !== "staff" && row?.role !== "moderator") return null;
  const exact = BY_KEY.get(row.rank ?? "");
  return exact?.role === row.role ? exact.key : row.role;
}

export const siteCan = (rank: SiteRank | null | undefined, what: SiteCan) =>
  !!rank && siteRankInfo(rank).can.includes(what);

/** Ranks this person can give out: admins all of them, leads the ones below them on their team. */
export function ranksToGive(rank: SiteRank | null | undefined): SiteRank[] {
  if (rank === "admin") return RANK_KEYS;
  if (!siteCan(rank, "ranks")) return [];
  const { role } = siteRankInfo(rank!);
  return SITE_RANKS.filter((r) => r.role === role && r.key !== rank).map((r) => r.key);
}

/** May someone with rank `by` move a person from `from` to `to`? Null means not on the team. */
export function canSetRank(by: SiteRank | null, from: SiteRank | null, to: SiteRank | null) {
  const give = ranksToGive(by);
  return (
    give.length > 0 && (from === null || give.includes(from)) && (to === null || give.includes(to))
  );
}
