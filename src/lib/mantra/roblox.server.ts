import type { RobloxGroupInfo } from "./types";

// Public Roblox web APIs. They do not allow browser CORS, so they are only called from the server.

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (res.status === 429)
    throw new Error("Roblox is rate limiting requests. Try again in a minute.");
  if (!res.ok) throw new Error(`Roblox returned ${res.status}.`);
  return (await res.json()) as T;
}

export async function fetchRobloxGroup(groupId: string): Promise<RobloxGroupInfo> {
  type Group = {
    id: number;
    name: string;
    description: string;
    memberCount: number;
    owner: { userId: number; username: string } | null;
  };
  type Roles = { roles: { id: number; name: string; rank: number; memberCount: number }[] };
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
  return {
    id: group.id,
    name: group.name,
    description: group.description,
    memberCount: group.memberCount,
    ownerName: group.owner?.username ?? null,
    ownerId: group.owner?.userId ?? null,
    iconUrl: icons.data[0]?.imageUrl ?? null,
    roles: roles.roles.sort((a, b) => a.rank - b.rank),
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
      `https://groups.roblox.com/v1/groups/${groupId}/roles/${roleId}/users?limit=100&sortOrder=Asc${cursor ? `&cursor=${cursor}` : ""}`,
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
