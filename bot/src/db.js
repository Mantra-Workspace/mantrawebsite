import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in bot/.env');

// Service-role client: bypasses RLS, so every query below scopes by workspace or guild itself.
// New Supabase keys (sb_secret_...) are not JWTs: send them only as the apikey header.
const isNewKey = key.startsWith('sb_secret_') || key.startsWith('sb_publishable_');
const keyFetch = (input, init = {}) => {
  const headers = new Headers(init.headers);
  if (isNewKey && headers.get('Authorization') === `Bearer ${key}`) headers.delete('Authorization');
  headers.set('apikey', key);
  return fetch(input, { ...init, headers });
};
export const db = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: keyFetch },
});

/** Checks the key works. Returns null when fine, or a message to show. */
export async function checkDatabase() {
  const { error, status } = await db.from('workspaces').select('id').limit(1);
  if (!error) return null;
  if (status === 401) return 'Supabase rejected SUPABASE_SERVICE_ROLE_KEY. Copy the secret key again from Supabase -> Project Settings -> API Keys.';
  if (error.code === '42P01' || error.code === 'PGRST205') return 'The database tables are missing. Run docs/database.sql in the Supabase SQL editor.';
  return `Database problem: ${error.message || status}`;
}

/** Tables added by later updates of docs/database.sql that are not there yet. */
export async function missingTables() {
  const missing = [];
  for (const t of ['message_activity', 'rank_roles', 'workspace_roles', 'workspace_role_holders', 'staff_of_week', 'interviews', 'team_agreements']) {
    const { error } = await db.from(t).select('*').limit(1);
    if (error?.code === 'PGRST205' || error?.code === '42P01') missing.push(t);
  }
  return missing;
}

const cache = new Map(); // guildId -> { ws, at }

/**
 * The workspace linked to a guild (via /setup), cached for 30 seconds.
 * Department servers resolve to their workspace too; `ws.server_kind` says which kind it is.
 */
export async function workspaceForGuild(guildId, { fresh = false } = {}) {
  const hit = cache.get(guildId);
  if (!fresh && hit && Date.now() - hit.at < 30_000) return hit.ws;
  const link = await db.from('workspace_servers').select('workspace_id, kind').eq('guild_id', guildId).maybeSingle();
  if (!link.error && link.data) {
    const { data: ws, error: wsError } = await db.from('workspaces').select('*').eq('id', link.data.workspace_id).maybeSingle();
    if (wsError) throw wsError;
    const result = ws ? { ...ws, server_kind: link.data.kind } : null;
    cache.set(guildId, { ws: result, at: Date.now() });
    return result;
  }
  const { data, error } = await db
    .from('workspaces')
    .select('*')
    .eq('discord_server_id', guildId)
    .not('bot_connected_at', 'is', null)
    .order('bot_connected_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  const result = data ? { ...data, server_kind: 'main' } : null;
  cache.set(guildId, { ws: result, at: Date.now() });
  return result;
}

/**
 * Is the workspace's saved main server really linked to it? Saved settings alone don't prove
 * that: only /setup, run inside the server by someone who manages it, creates the link.
 */
export async function ownsServer(workspaceId, guildId) {
  if (!workspaceId || !guildId) return false;
  return (await workspaceForGuild(guildId).catch(() => null))?.id === workspaceId;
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
