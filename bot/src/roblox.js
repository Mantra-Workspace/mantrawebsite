// Public Roblox web APIs used by the bot.

async function getJson(url, init) {
  const res = await fetch(url, { ...init, headers: { accept: 'application/json', 'content-type': 'application/json', ...init?.headers } });
  if (!res.ok) throw new Error(`Roblox ${res.status} for ${new URL(url).pathname}`);
  return res.json();
}

/** Looks up a user by username. Returns { id, name, displayName } or null. */
export async function userByName(username) {
  const body = JSON.stringify({ usernames: [username], excludeBannedUsers: true });
  const res = await getJson('https://users.roblox.com/v1/usernames/users', { method: 'POST', body });
  return res.data?.[0] ?? null;
}

export async function userById(id) {
  return getJson(`https://users.roblox.com/v1/users/${id}`);
}

/** The user's rank in a group, or rank 0 if they are not a member. */
export async function groupRank(userId, groupId) {
  const res = await getJson(`https://groups.roblox.com/v2/users/${userId}/groups/roles`);
  const entry = res.data?.find((g) => String(g.group.id) === String(groupId));
  return entry ? { rank: entry.role.rank, name: entry.role.name } : { rank: 0, name: 'Guest' };
}

export async function headshot(userId) {
  const res = await getJson(
    `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`,
  ).catch(() => null);
  return res?.data?.[0]?.imageUrl ?? null;
}

const WORDS = ['apple', 'river', 'cloud', 'tiger', 'maple', 'ocean', 'piano', 'comet', 'lemon', 'forest', 'candle', 'rocket', 'meadow', 'pepper', 'violet', 'harbor', 'falcon', 'cobalt', 'willow', 'ember'];

/** A short phrase the member puts in their Roblox "About" to prove ownership. */
export function verificationPhrase() {
  const pick = () => WORDS[Math.floor(Math.random() * WORDS.length)];
  return `mantra ${pick()} ${pick()} ${pick()} ${Math.floor(100 + Math.random() * 900)}`;
}
