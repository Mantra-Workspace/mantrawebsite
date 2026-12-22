import { roleForRank, type RankAccess } from "./perms";
import type { MemberRole } from "./types";

/**
 * Roblox lets one person hold several ranks in a group, so a roster can list them more than
 * once. Keeps one row per person: their highest rank. The database refuses a save that has
 * the same person twice.
 */
export function onePerPerson<T extends { roblox_user_id: number | null; rank_number: number }>(
  rows: T[],
): T[] {
  const best = new Map<number | T, T>();
  for (const row of rows) {
    const had = best.get(row.roblox_user_id ?? row);
    if (!had || row.rank_number > had.rank_number) best.set(row.roblox_user_id ?? row, row);
  }
  return [...best.values()];
}

export type SyncMode =
  /** By itself, in the background. */
  | "auto"
  /** An admin asked for it: every role goes back to what the rank says. */
  | "apply"
  /** The same, and people whose rank has no access are taken out. */
  | "remove";

const level = { staff: 1, manager: 2, admin: 3, owner: 4 };

/**
 * The workspace role someone should have now that their Roblox rank is `rank`. In the background a
 * role only moves when the rank moved, so a role an admin set by hand stays.
 */
export function nextRole(
  member: { role: MemberRole; roblox_rank: number | null },
  rank: number,
  rules: { rank_access: RankAccess | null; join_min_rank: number | null },
  mode: SyncMode,
): MemberRole | "remove" {
  const access = rules.rank_access ?? {};
  const ruled = Object.keys(access).length > 0;
  const wanted = rank < (rules.join_min_rank ?? 0) ? "none" : roleForRank(rank, access);
  if (mode !== "auto") {
    if (wanted === "none") return mode === "remove" ? "remove" : member.role;
    return ruled ? wanted : member.role;
  }
  if (member.roblox_rank === rank) return member.role;
  // First check: their role may have been picked by hand, so it can go up but not down.
  if (member.roblox_rank === null)
    return ruled && wanted !== "none" && level[wanted] > level[member.role] ? wanted : member.role;
  // Lost the rank that let them in: keep no more than the basics until an admin decides.
  if (wanted === "none") return "staff";
  return ruled ? wanted : member.role;
}
