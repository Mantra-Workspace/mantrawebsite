import { z } from 'zod';
export const workspaceSchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters.').max(80),
  discord_server_id: z.string().regex(/^\d{17,20}$/, 'Enter a valid Discord server ID (17–20 digits).'),
  roblox_group_id: z.string().regex(/^\d{1,20}$/, 'Enter a numeric Roblox group ID.'),
});
export const workspaceSettingsSchema = z.object({ id: z.string().uuid(), verification_enabled: z.boolean(), role_sync_enabled: z.boolean(), welcome_enabled: z.boolean() });
export const profileSchema = z.object({ display_name: z.string().trim().min(2).max(80), roblox_username: z.string().trim().max(20) });
