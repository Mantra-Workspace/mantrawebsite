import { supabase } from "@/integrations/supabase/client";

export type Provider = "discord" | "roblox";

const providerId = (p: Provider) => (p === "roblox" ? "custom:roblox" : "discord");
const scopes = (p: Provider) => (p === "roblox" ? "openid profile" : "identify email guilds");

/** Starts an OAuth sign-in and returns to `next` afterwards. */
export async function signInWith(p: Provider, next = "/dashboard") {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: providerId(p) as "discord",
    options: {
      redirectTo: `${window.location.origin}${next}`,
      skipBrowserRedirect: true,
      scopes: scopes(p),
    },
  });
  if (error || !data.url)
    throw new Error(`${p === "roblox" ? "Roblox" : "Discord"} sign-in is not enabled yet.`);
  window.location.assign(data.url);
}

/** Links a second provider to the signed-in account (needs manual linking enabled in Supabase). */
export async function linkProvider(p: Provider, next = "/verify") {
  const { data, error } = await supabase.auth.linkIdentity({
    provider: providerId(p) as "discord",
    options: {
      redirectTo: `${window.location.origin}${next}`,
      skipBrowserRedirect: true,
      scopes: scopes(p),
    },
  });
  if (error || !data.url) throw new Error(error?.message ?? "Account linking is not enabled yet.");
  window.location.assign(data.url);
}

export async function signOut() {
  await supabase.auth.signOut();
}
