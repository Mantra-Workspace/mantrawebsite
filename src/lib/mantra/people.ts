// One person can be on the roster (from Roblox or Discord), signed in to the website, or both.
// Records are kept under the first of their keys, and found again through any of them, so
// linking Roblox later doesn't lose anything.

export interface Person {
  /** r<Roblox id>, d<Discord id> or u<Mantra account id>. */
  key: string;
  /** Every key that means this person, the main one first. */
  keys: string[];
  name: string;
  avatar: string | null;
  /** Their Mantra account, when they've signed in and joined. */
  userId: string | null;
  robloxId: number | null;
  rank: string | null;
  rankNumber: number;
  status: "active" | "loa" | "suspended" | "inactive";
  since: string | null;
}

interface RosterRow {
  id: string;
  roblox_user_id: number | null;
  roblox_username: string;
  display_name: string | null;
  rank_number: number;
  rank_name: string;
  status: Person["status"];
  discord_id?: string | null;
  discord_avatar?: string | null;
  created_at?: string;
}
interface MemberRow {
  user_id: string;
  role: string;
  roblox_user_id?: number | null;
  created_at?: string;
}
interface ProfileRow {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  roblox_username?: string | null;
}
interface AccountRow {
  user_id: string | null;
  roblox_user_id: number | null;
  discord_id?: string | null;
}

export function mergePeople(
  roster: RosterRow[],
  members: MemberRow[],
  profiles: ProfileRow[],
  accounts: AccountRow[],
): Person[] {
  const profile = new Map(profiles.map((p) => [p.id, p]));
  const out: Person[] = [];
  const byKey = new Map<string, Person>();
  const put = (p: Person) => {
    out.push(p);
    for (const k of p.keys) byKey.set(k, p);
  };
  for (const s of roster) {
    const keys = [
      ...(s.roblox_user_id ? [`r${s.roblox_user_id}`] : []),
      ...(s.discord_id ? [`d${s.discord_id}`] : []),
    ];
    if (!keys.length) keys.push(`d${s.id}`);
    if (keys.some((k) => byKey.has(k))) continue;
    put({
      key: keys[0]!,
      keys,
      name: s.roblox_username || s.display_name || "Member",
      avatar: s.discord_avatar ?? null,
      userId: null,
      robloxId: s.roblox_user_id,
      rank: s.rank_name,
      rankNumber: s.rank_number,
      status: s.status,
      since: s.created_at ?? null,
    });
  }
  for (const m of members) {
    const mine = accounts.filter((a) => a.user_id === m.user_id);
    const robloxId = m.roblox_user_id ?? mine.find((a) => a.roblox_user_id)?.roblox_user_id ?? null;
    const keys = [
      ...(robloxId ? [`r${robloxId}`] : []),
      ...mine.flatMap((a) => (a.discord_id ? [`d${a.discord_id}`] : [])),
      `u${m.user_id}`,
    ];
    const p = profile.get(m.user_id);
    const found = keys.map((k) => byKey.get(k)).find((x) => x && !x.userId);
    if (found) {
      found.userId = m.user_id;
      found.robloxId ??= robloxId;
      found.avatar = p?.avatar_url ?? found.avatar;
      for (const k of keys) {
        if (!found.keys.includes(k)) found.keys.push(k);
        if (!byKey.has(k)) byKey.set(k, found);
      }
      continue;
    }
    put({
      key: keys[0]!,
      keys,
      name: p?.roblox_username ?? p?.display_name ?? "Member",
      avatar: p?.avatar_url ?? null,
      userId: m.user_id,
      robloxId,
      rank: m.role === "owner" ? "Owner" : null,
      rankNumber: 0,
      status: "active",
      since: m.created_at ?? null,
    });
  }
  return out.sort((a, b) => b.rankNumber - a.rankNumber || a.name.localeCompare(b.name));
}

/** The rows about one person, whichever of their keys they were saved under. */
export function rowsOf<T extends { person: string }>(rows: T[], p: Pick<Person, "keys">) {
  return rows.filter((r) => p.keys.includes(r.person));
}

// ------------------------------------------------------------------ attendance
export type AttendanceStatus = "present" | "late" | "absent" | "excused";
export interface AttendanceRow {
  session_id: string;
  person: string;
  name: string;
  status: AttendanceStatus;
  source: "web" | "game" | "self";
  marked_by_name: string | null;
  marked_at: string;
}
interface SessionLike {
  id: string;
  slots?: { user_id: string | null }[] | null;
  host_user_id?: string | null;
}

/**
 * How reliable someone is. Only sessions where attendance was taken count: somebody who signed up
 * for one of those and wasn't marked at all didn't come.
 */
export function attendanceOf(p: Person, sessions: SessionLike[], rows: AttendanceRow[]) {
  const taken = new Set(rows.map((r) => r.session_id));
  const mine = new Map(rowsOf(rows, p).map((r) => [r.session_id, r.status]));
  let signedUp = 0;
  let came = 0;
  let late = 0;
  let missed = 0;
  let excused = 0;
  for (const s of sessions) {
    if (!taken.has(s.id)) continue;
    const signed = !!p.userId && (s.slots ?? []).some((x) => x.user_id === p.userId);
    const status = mine.get(s.id);
    if (signed) signedUp += 1;
    if (status === "present" || status === "late") came += 1;
    if (status === "late") late += 1;
    if (status === "excused") excused += 1;
    if (status === "absent" || (signed && !status)) missed += 1;
  }
  return { signedUp, came, late, missed, excused };
}

// ------------------------------------------------------------------ promotions
export interface PromotionRule {
  id: string;
  name: string;
  from_rank: string | null;
  to_rank: string | null;
  weeks: number;
  clean_days: number;
  training_ids: string[];
  min_attended: number;
}
export interface PromotionCheck {
  label: string;
  ok: boolean;
}

/** Each thing a rule asks for, and whether this person has it. */
export function checkRule(
  rule: PromotionRule,
  facts: {
    streak: number;
    quota: number;
    lastWarning: string | null;
    passed: Set<string>;
    trainings: { id: string; name: string }[];
    attended: number;
  },
  now = Date.now(),
): PromotionCheck[] {
  const out: PromotionCheck[] = [];
  if (rule.weeks > 0)
    out.push({
      label:
        facts.quota > 0
          ? `${Math.min(facts.streak, rule.weeks)} of ${rule.weeks} weeks over the goal`
          : "No weekly goal is set",
      ok: facts.quota > 0 && facts.streak >= rule.weeks,
    });
  if (rule.clean_days > 0)
    out.push({
      label: `No warnings in ${rule.clean_days} days`,
      ok: !facts.lastWarning || now - Date.parse(facts.lastWarning) > rule.clean_days * 86400000,
    });
  for (const id of rule.training_ids) {
    const t = facts.trainings.find((x) => x.id === id);
    if (t) out.push({ label: `Passed ${t.name}`, ok: facts.passed.has(id) });
  }
  if (rule.min_attended > 0)
    out.push({
      label: `${Math.min(facts.attended, rule.min_attended)} of ${rule.min_attended} sessions attended`,
      ok: facts.attended >= rule.min_attended,
    });
  return out;
}
