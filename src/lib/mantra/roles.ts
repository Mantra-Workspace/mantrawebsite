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
  /** People it was given to by hand (user ids). */
  people: string[];
}

/** Full admin access is only given in Invites & access, never by a role. */
export const ROLE_PERMS = PERMS.filter((p) => p.key !== "admin");
const ROLE_PERM_KEYS = new Set<string>(ROLE_PERMS.map((p) => p.key));

export function hasRole(
  role: Pick<WorkspaceRole, "ranks" | "people">,
  person: { userId?: string | null | undefined; rank?: number | null | undefined },
) {
  return (
    (!!person.rank && role.ranks.includes(person.rank)) ||
    (!!person.userId && role.people.includes(person.userId))
  );
}

/** Adds what someone's roles allow to what they could already do. Never takes anything away. */
export function withRolePerms(perms: PermSet, extra: readonly string[]): PermSet {
  const out = { ...perms };
  for (const p of extra) if (ROLE_PERM_KEYS.has(p)) out[p as Perm] = true;
  return out;
}
