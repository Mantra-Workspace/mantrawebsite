import { serviceClient } from "./service.server";

/** Name, picture and Roblox username of an account, as the rest of the site shows them. */
export async function accountCard(userId: string) {
  const db = serviceClient();
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error || !data.user) throw new Error("That account doesn't exist anymore.");
  const m = (data.user.user_metadata ?? {}) as Record<string, unknown>;
  const str = (k: string) => (typeof m[k] === "string" && m[k] ? (m[k] as string) : null);
  const { data: verified } = await db
    .from("verified_accounts")
    .select("roblox_username")
    .eq("user_id", userId)
    .limit(1);
  const roblox =
    str("roblox_username") ??
    ((verified ?? [])[0] as { roblox_username?: string } | undefined)?.roblox_username ??
    null;
  return {
    name: (
      str("full_name") ??
      str("preferred_username") ??
      str("name") ??
      roblox ??
      "Mantra team"
    ).slice(0, 60),
    avatar_url:
      str("discord_avatar") ?? str("avatar_url") ?? str("roblox_avatar") ?? str("picture"),
    roblox_username: roblox,
  };
}
