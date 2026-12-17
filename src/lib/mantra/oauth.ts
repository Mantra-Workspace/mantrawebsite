import { supabase } from "@/integrations/supabase/client";
import { logoutSession } from "./session.functions";

export type Provider = "discord" | "roblox";

/** Starts a first-party OAuth sign-in (handled by our own server routes). */
export async function signInWith(p: Provider, next = "/dashboard") {
  const params = new URLSearchParams({ next });
  window.location.assign(`/auth/${p}?${params.toString()}`);
}

/** Links a second provider to the signed-in account (used by /verify). */
export async function linkProvider(p: Provider, next = "/verify") {
  const params = new URLSearchParams({ next, link: "1" });
  window.location.assign(`/auth/${p}?${params.toString()}`);
}

export async function signOut() {
  try {
    await logoutSession();
  } catch {
    /* cookie may already be gone */
  }
  try {
    await supabase.auth.signOut();
  } catch {
    /* no Supabase session */
  }
  window.location.assign("/");
}
