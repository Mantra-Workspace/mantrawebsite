import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in bot/.env');

// Service-role client: bypasses RLS, so every query below scopes by workspace or guild itself.
export const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const cache = new Map(); // guildId -> { ws, at }

/** The workspace linked to a guild (via /setup), cached for 30 seconds. */
export async function workspaceForGuild(guildId, { fresh = false } = {}) {
  const hit = cache.get(guildId);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.ws;
  const { data, error } = await db
    .from('workspaces')
    .select('*')
    .eq('discord_server_id', guildId)
    .not('bot_connected_at', 'is', null)
    .order('bot_connected_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  cache.set(guildId, { ws: data, at: Date.now() });
  return data;
}

export function forgetGuild(guildId) {
  cache.delete(guildId);
}

export async function verifiedAccount(discordId) {
  const { data } = await db.from('verified_accounts').select('*').eq('discord_id', discordId).maybeSingle();
  return data;
}

export async function roleBinds(workspaceId) {
  const { data } = await db.from('role_binds').select('*').eq('workspace_id', workspaceId);
  return data ?? [];
}
