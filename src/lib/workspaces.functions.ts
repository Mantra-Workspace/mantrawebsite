import { createServerFn } from '@tanstack/react-start';
import { requireMantraAuth } from './mantra-auth.server';
import { workspaceSchema, workspaceSettingsSchema, profileSchema } from './workspace-schema';
export const listWorkspaces = createServerFn({ method: 'GET' }).middleware([requireMantraAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.from('workspaces').select('*').eq('owner_id', context.userId).order('created_at', { ascending: false }).limit(100);
  if (error) throw new Error('Your workspaces could not be loaded.');
  return data;
});
export const createWorkspace = createServerFn({ method: 'POST' }).middleware([requireMantraAuth]).inputValidator(workspaceSchema).handler(async ({ context, data }) => {
  const { data: workspace, error } = await context.supabase.from('workspaces').insert({ ...data, owner_id: context.userId }).select().single();
  if (error) throw new Error('Your workspace could not be saved. Please try again.');
  return workspace;
});
export const saveWorkspaceSettings = createServerFn({ method: 'POST' }).middleware([requireMantraAuth]).inputValidator(workspaceSettingsSchema).handler(async ({ context, data }) => {
  const { id, ...settings } = data;
  const { data: workspace, error } = await context.supabase.from('workspaces').update(settings).eq('id', id).eq('owner_id', context.userId).select().single();
  if (error) throw new Error('Settings could not be saved.');
  return workspace;
});
export const getProfile = createServerFn({ method: 'GET' }).middleware([requireMantraAuth]).handler(async ({ context }) => {
  const { data, error } = await context.supabase.from('profiles').select('display_name, roblox_username, avatar_url').eq('id', context.userId).maybeSingle();
  if (error) throw new Error('Profile could not be loaded.');
  return data;
});
export const saveProfile = createServerFn({ method: 'POST' }).middleware([requireMantraAuth]).inputValidator(profileSchema).handler(async ({ context, data }) => {
  const { error } = await context.supabase.from('profiles').update(data).eq('id', context.userId);
  if (error) throw new Error('Profile could not be saved.');
  return { ok: true };
});
