import { PERMS, type Perm, type PermSet } from "./perms";

// Roles a workspace makes itself, like Trainer or Event Host. People get one from their Roblox
// rank or by hand. A role adds permissions on the website, and can have a matching Discord role.

export interface WorkspaceRole {
  id: string;
  name: string;
  color: number;
  hoist: boolean;
  /** Roblox ranks that get this role by themselves. */
  ranks: number[];
  perms: Perm[];
  in_discord: boolean;
  discord_role_id: string | null;
  created_by_mantra: boolean;
  /** What stopped the bot last time, in plain words. */
  sync_note: string | null;
  /** Copied from Discord: Discord decides who has it, and its name and colour. */
  from_discord: boolean;
  /** How many people have it in Discord. Null until the bot has counted. */
  discord_count: number | null;
  /** People who have it by hand, or through Discord (user ids). */
  people: string[];
  /** Discord ids of people on the staff list who have it in Discord. */
  discord_people: string[];
}

/** Full admin access is only given in Invites & access, never by a role. */
export const ROLE_PERMS = PERMS.filter((p) => p.key !== "admin");
const ROLE_PERM_KEYS = new Set<string>(ROLE_PERMS.map((p) => p.key));

export function hasRole(
  role: Pick<WorkspaceRole, "ranks" | "people"> & { discord_people?: string[] },
  person: {
    userId?: string | null | undefined;
    rank?: number | null | undefined;
    discordId?: string | null | undefined;
  },
) {
  return (
    (!!person.rank && role.ranks.includes(person.rank)) ||
    (!!person.userId && role.people.includes(person.userId)) ||
    (!!person.discordId && !!role.discord_people?.includes(person.discordId))
  );
}

/** Adds what someone's roles allow to what they could already do. Never takes anything away. */
export function withRolePerms(perms: PermSet, extra: readonly string[]): PermSet {
  const out = { ...perms };
  for (const p of extra) if (ROLE_PERM_KEYS.has(p)) out[p as Perm] = true;
  return out;
}

export interface ReadyRole {
  name: string;
  text: string;
  color: number;
  perms: Perm[];
}

const BASICS: Perm[] = ["attend", "leave_request", "wall"];
const SENIOR_STAFF: Perm[] = [...BASICS, "sessions", "activity", "announce"];
const MODERATOR: Perm[] = [...BASICS, "moderation", "review"];

/** Ready-made roles, lowest first. Each step up can do everything the one before it can. */
export const READY_ROLES: { group: string; roles: ReadyRole[] }[] = [
  {
    group: "Staff",
    roles: [
      {
        name: "Junior Staff",
        text: "Signs up for slots, asks for leave, posts on the wall",
        color: 0x9fd8b4,
        perms: BASICS,
      },
      {
        name: "Staff",
        text: "Also plans sessions",
        color: 0x57c785,
        perms: [...BASICS, "sessions"],
      },
      {
        name: "Senior Staff",
        text: "Also posts announcements and sees everyone's activity",
        color: 0x2f9e5f,
        perms: SENIOR_STAFF,
      },
      {
        name: "Staffing Lead",
        text: "Also reviews leave, keeps staff records, writes documents",
        color: 0x1d6b40,
        perms: [...SENIOR_STAFF, "leave_review", "records", "documents"],
      },
    ],
  },
  {
    group: "Moderation",
    roles: [
      {
        name: "Junior Moderator",
        text: "Opens moderation cases",
        color: 0xf1a9a0,
        perms: [...BASICS, "moderation"],
      },
      {
        name: "Moderator",
        text: "Also approves or declines punishments and appeals",
        color: 0xe57368,
        perms: MODERATOR,
      },
      {
        name: "Senior Moderator",
        text: "Also sees everyone's activity",
        color: 0xd0443a,
        perms: [...MODERATOR, "activity"],
      },
      {
        name: "Moderation Lead",
        text: "Also keeps staff records, posts announcements, writes documents",
        color: 0x932a22,
        perms: [...MODERATOR, "activity", "records", "announce", "documents"],
      },
    ],
  },
  {
    group: "Sessions",
    roles: [
      {
        name: "Trainer",
        text: "Plans trainings and signs up for slots",
        color: 0,
        perms: ["sessions", "attend"],
      },
      {
        name: "Event Host",
        text: "Plans events and posts about them",
        color: 0,
        perms: ["sessions", "announce"],
      },
    ],
  },
];

export const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A name no other role has. Discord allows two roles with the same name, a workspace doesn't. */
export function freeName(wanted: string, taken: readonly string[]) {
  const base = wanted.trim().slice(0, 60).trim() || "Role";
  const used = new Set(taken.map((n) => n.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  for (let n = 1; ; n++) {
    const end = n === 1 ? " (Discord)" : ` (Discord ${n})`;
    const name = base.slice(0, 60 - end.length).trim() + end;
    if (!used.has(name.toLowerCase())) return name;
  }
}
