import type { RobloxGroupInfo } from "./types";

// Public Roblox web APIs. They do not allow browser CORS, so they are only called from the server.

// Short-lived cache so repeated page loads don't hit Roblox again (and get rate limited).
const cache = new Map<string, { at: number; value: unknown }>();
const CACHE_MS = 5 * 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson<T>(url: string): Promise<T> {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value as T;
  // Roblox rate limits shared hosting IPs quite often. Back off and retry a few times.
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (res.status === 429 || res.status >= 500) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 700 * 2 ** attempt;
      await sleep(Math.min(wait, 5000));
      continue;
    }
    if (!res.ok) throw new Error(`Roblox returned ${res.status}.`);
    const value = (await res.json()) as T;
    cache.set(url, { at: Date.now(), value });
    if (cache.size > 500) cache.delete(cache.keys().next().value as string);
    return value;
  }
  throw new Error("Roblox is busy right now. Give it a minute and try again.");
}

export async function fetchRobloxGroup(groupId: string): Promise<RobloxGroupInfo> {
  type Group = {
    id: number;
    name: string;
    description: string;
    memberCount: number;
    owner: { userId: number; username: string } | null;
  };
  type Role = { id: number; name: string; rank: number; memberCount: number };
  type Roles = { roles: Role[] };
  type Icons = { data: { imageUrl: string | null }[] };
  const [group, roles, icons] = await Promise.all([
    getJson<Group>(`https://groups.roblox.com/v1/groups/${groupId}`).catch(() => {
      throw new Error("That Roblox group could not be found.");
    }),
    getJson<Roles>(`https://groups.roblox.com/v1/groups/${groupId}/roles`),
    getJson<Icons>(
      `https://thumbnails.roblox.com/v1/groups/icons?groupIds=${groupId}&size=150x150&format=Png&isCircular=false`,
    ).catch(() => ({ data: [] })),
  ]);
  // Some groups have more than one role with the same rank number. Everything in Mantra keys
  // ranks by their number, so keep one role per rank (the one with the most members).
  const onePerRank = new Map<number, Role>();
  for (const role of roles.roles) {
    const current = onePerRank.get(role.rank);
    if (!current || role.memberCount > current.memberCount) onePerRank.set(role.rank, role);
  }
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    memberCount: group.memberCount,
    ownerName: group.owner?.username ?? null,
    ownerId: group.owner?.userId ?? null,
    iconUrl: icons.data[0]?.imageUrl ?? null,
    roles: [...onePerRank.values()].sort((a, b) => a.rank - b.rank),
  };
}

export async function fetchRoleMembers(groupId: string, roleId: number, cap = 1000) {
  type Page = {
    data: { userId: number; username: string; displayName: string }[];
    nextPageCursor: string | null;
  };
  const out: Page["data"] = [];
  let cursor: string | null = "";
  while (cursor !== null && out.length < cap) {
    const page: Page = await getJson<Page>(
      `https://groups.roblox.com/v1/groups/${groupId}/roles/${roleId}/users?limit=100&sortOrder=Asc${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    out.push(...page.data);
    cursor = page.nextPageCursor;
  }
  return out;
}

export async function fetchHeadshots(userIds: number[]): Promise<Record<number, string>> {
  const result: Record<number, string> = {};
  for (let i = 0; i < userIds.length; i += 100) {
    const batch = userIds.slice(i, i + 100);
    type Res = { data: { targetId: number; imageUrl: string | null }[] };
    const res = await getJson<Res>(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${batch.join(",")}&size=48x48&format=Png&isCircular=false`,
    ).catch(() => ({ data: [] }));
    for (const item of res.data) if (item.imageUrl) result[item.targetId] = item.imageUrl;
  }
  return result;
}

export type UserGroup = {
  id: number;
  name: string;
  memberCount: number;
  rank: number;
  roleName: string;
  iconUrl: string | null;
};

/** Groups a Roblox user is in, highest rank first (owners at the top). */
export async function fetchUserGroups(userId: string): Promise<UserGroup[]> {
  type Res = {
    data: {
      group: { id: number; name: string; memberCount: number };
      role: { name: string; rank: number };
    }[];
  };
  const res = await getJson<Res>(`https://groups.roblox.com/v2/users/${userId}/groups/roles`);
  const groups = res.data
    .map((g) => ({
      id: g.group.id,
      name: g.group.name,
      memberCount: g.group.memberCount,
      rank: g.role.rank,
      roleName: g.role.name,
      iconUrl: null as string | null,
    }))
    .sort((a, b) => b.rank - a.rank || b.memberCount - a.memberCount)
    .slice(0, 50);
  if (groups.length) {
    type Icons = { data: { targetId: number; imageUrl: string | null }[] };
    const icons = await getJson<Icons>(
      `https://thumbnails.roblox.com/v1/groups/icons?groupIds=${groups.map((g) => g.id).join(",")}&size=150x150&format=Png&isCircular=false`,
    ).catch(() => ({ data: [] }));
    const byId = new Map(icons.data.map((i) => [i.targetId, i.imageUrl]));
    for (const g of groups) g.iconUrl = byId.get(g.id) ?? null;
  }
  return groups;
}

/** Someone's rank in one group (0 when they aren't in it). Their highest, if they hold several. */
export async function fetchGroupRank(groupId: string, userId: string) {
  type Res = { data: { group: { id: number }; role: { name: string; rank: number } }[] };
  const res = await getJson<Res>(`https://groups.roblox.com/v2/users/${userId}/groups/roles`);
  const role = res.data
    .filter((g) => String(g.group.id) === String(groupId))
    .map((g) => g.role)
    .sort((a, b) => b.rank - a.rank)[0];
  return { rank: role?.rank ?? 0, roleName: role?.name ?? "Guest" };
}

/** Looks up a Roblox user by username. Returns null if there's no such user. */
export async function fetchUserByName(username: string) {
  const res = await fetch("https://users.roblox.com/v1/usernames/users", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ usernames: [username], excludeBannedUsers: true }),
  });
  if (res.status === 429)
    throw new Error("Roblox is busy right now. Give it a minute and try again.");
  if (!res.ok) throw new Error(`Roblox returned ${res.status}.`);
  const body = (await res.json()) as { data: { id: number; name: string; displayName: string }[] };
  return body.data[0] ?? null;
}

// ------------------------------------------------------------------ games
export interface RobloxGame {
  universeId: number;
  placeId: number;
  name: string;
}

/** The public games of a group, most visited first. */
export async function fetchGroupGames(groupId: string): Promise<RobloxGame[]> {
  type Page = {
    data: { id: number; name: string; rootPlace: { id: number } | null; placeVisits: number }[];
  };
  const page = await getJson<Page>(
    `https://games.roblox.com/v2/groups/${groupId}/gamesV2?accessFilter=2&limit=50&sortOrder=Desc`,
  );
  return page.data
    .filter((g) => g.rootPlace)
    .sort((a, b) => b.placeVisits - a.placeVisits)
    .map((g) => ({ universeId: g.id, placeId: g.rootPlace!.id, name: g.name.slice(0, 100) }));
}

const changed = { at: 0, value: new Map<number, string>() };
/** When each game last changed on Roblox. Never holds the page up: no answer means no times. */
export async function fetchGamesChanged(universes: number[]) {
  if (Date.now() - changed.at < 30_000) return changed.value;
  changed.at = Date.now();
  try {
    const res = await fetch(
      `https://games.roblox.com/v1/games?universeIds=${universes.join(",")}`,
      { headers: { accept: "application/json" }, signal: AbortSignal.timeout(2500) },
    );
    if (!res.ok) return changed.value;
    const body = (await res.json()) as { data: { id: number; updated: string }[] };
    changed.value = new Map(body.data.map((g) => [g.id, g.updated]));
  } catch {
    // Keep the last times.
  }
  return changed.value;
}

/** Finds a game from the number in its link. */
export async function fetchGameByPlace(placeId: string): Promise<RobloxGame> {
  const { universeId } = await getJson<{ universeId: number | null }>(
    `https://apis.roblox.com/universes/v1/places/${placeId}/universe`,
  );
  if (!universeId) throw new Error("That Roblox game could not be found.");
  const games = await getJson<{ data: { id: number; rootPlaceId: number; name: string }[] }>(
    `https://games.roblox.com/v1/games?universeIds=${universeId}`,
  );
  const g = games.data[0];
  return {
    universeId,
    placeId: g?.rootPlaceId ?? Number(placeId),
    name: (g?.name ?? "Roblox game").slice(0, 100),
  };
}
