import { describe, expect, it } from 'vitest';
import { workspaceSchema, workspaceSettingsSchema } from '@/lib/workspace-schema';
describe('workspace creation', () => {
 it('accepts a workspace linking a Discord server and Roblox group', () => { expect(workspaceSchema.parse({name:'Mantra community', discord_server_id:'123456789012345678',roblox_group_id:'1234567'})).toEqual({name:'Mantra community',discord_server_id:'123456789012345678',roblox_group_id:'1234567'}); });
 it('requires a valid Discord server ID', () => { expect(workspaceSchema.safeParse({name:'Mantra community',discord_server_id:'not-a-server',roblox_group_id:'123'}).success).toBe(false); });
 it('requires a numeric Roblox group ID', () => { expect(workspaceSchema.safeParse({name:'Mantra community',discord_server_id:'123456789012345678',roblox_group_id:'https://roblox.com/groups/123'}).success).toBe(false); });
 it('keeps each bot preference independently configurable', () => { expect(workspaceSettingsSchema.parse({id:'a3dde230-fec1-4191-bc91-208d7c2f2dba',verification_enabled:true,role_sync_enabled:false,welcome_enabled:true})).toMatchObject({verification_enabled:true,role_sync_enabled:false,welcome_enabled:true}); });
});
