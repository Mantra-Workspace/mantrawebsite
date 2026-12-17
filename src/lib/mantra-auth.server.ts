import { createMiddleware } from '@tanstack/react-start';
import { getRequest, setResponseHeader } from '@tanstack/react-start/server';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
export const requireMantraAuth = createMiddleware({ type: 'function' }).server(async ({ next }) => {
  const token = getRequest().headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) throw new Error('Sign in to manage your workspace.');
  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_PUBLISHABLE_KEY'] ?? process.env['SUPABASE_ANON_KEY'];
  if (!url || !key) throw new Error('Account connection is not configured.');
  const client = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new Error('Please sign in again.');
  setResponseHeader('Cache-Control', 'private, no-store');
  return next({ context: { supabase: client, userId: data.user.id } });
});
