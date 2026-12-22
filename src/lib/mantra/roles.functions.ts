import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requirePerm, requireRole } from "./access.server";
import { ROLE_PERMS, type WorkspaceRole } from "./roles";
import type { Perm } from "./perms";
import type { serviceClient } from "./service.server";

type Db = ReturnType<typeof serviceClient>;
type PgError = { code?: string } | null;
const id = z.string().uuid();
const MAX_ROLES = 50;

const missing = (e: PgError) => ["42P01", "PGRST205"].includes(e?.code ?? "");
function fail(error: PgError, fallback: string): never {
  if (missing(error)) throw new Error("Mantra database update pending: apply docs/database.sql.");
  throw new Error(fallback);
}

type Row = Omit<WorkspaceRole, "people">;
const COLUMNS =
  "id, name, color, hoist, ranks, perms, in_discord, discord_role_id, created_by_mantra, sync_note";

/** Every role in the workspace, and who was given each one by hand. */
export const listRoles = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const [roles, people] = await Promise.all([
      context.supabase
        .from("workspace_roles")
        .select(COLUMNS)
        .eq("workspace_id", data.id)
        .order("created_at"),
      context.supabase
        .from("workspace_role_members")
        .select("role_id, user_id")
        .eq("workspace_id", data.id),
    ]);
    const error = roles.error ?? people.error;
    // The page explains what to do when the tables aren't there yet.
    if (missing(error)) return { ready: false, roles: [] as WorkspaceRole[] };
    if (error) fail(error, "Roles could not be loaded.");
    const given = (people.data ?? []) as { role_id: string; user_id: string }[];
    return {
      ready: true,
      roles: ((roles.data ?? []) as Row[]).map((r) => ({
        ...r,
        people: given.filter((g) => g.role_id === r.id).map((g) => g.user_id),
      })) as WorkspaceRole[],
    };
  });

/** Asks the bot to make the Discord roles match. False when no bot is connected. */
async function queueSync(db: Db, workspaceId: string, remove: string[] = []) {
  const { data: ws } = await db
    .from("workspaces")
    .select("bot_connected_at")
    .eq("id", workspaceId)
    .maybeSingle();
  if (!(ws as { bot_connected_at: string | null } | null)?.bot_connected_at) return false;
  if (!remove.length) {
    // One waiting job already covers this change.
    const { data: waiting } = await db
      .from("bot_jobs")
      .select("id")
      .eq("workspace_id", workspaceId)
      .eq("kind", "workspace_roles")
      .eq("status", "pending")
      .limit(1);
    if (waiting?.length) return true;
  }
  const { error } = await db
    .from("bot_jobs")
    .insert({ workspace_id: workspaceId, kind: "workspace_roles", payload: { remove }, status: "pending" });
  if (error) throw new Error("Saved here, but the bot could not be asked to update Discord.");
  return true;
}

export const saveRole = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      roleId: id.optional(),
      name: z.string().trim().min(1, "Give the role a name.").max(60),
      color: z.number().int().min(0).max(16777215),
      hoist: z.boolean(),
      ranks: z.array(z.number().int().min(1).max(255)).max(255),
      perms: z.array(z.enum(ROLE_PERMS.map((p) => p.key) as [Perm, ...Perm[]])).max(20),
      people: z.array(id).max(500),
      inDiscord: z.boolean(),
      /** A Discord role they already have. Empty means the bot makes one. */
      useDiscordRole: z
        .string()
        .regex(/^\d{17,20}$/)
        .nullable(),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    await requirePerm(db, data.id, context.userId, "admin");
    const [{ data: ws }, all] = await Promise.all([
      db.from("workspaces").select("discord_roles").eq("id", data.id).maybeSingle(),
      db.from("workspace_roles").select(COLUMNS).eq("workspace_id", data.id),
    ]);
    if (all.error) fail(all.error, "The role could not be saved.");
    const roles = (all.data ?? []) as Row[];
    const before = data.roleId ? roles.find((r) => r.id === data.roleId) : null;
    if (data.roleId && !before) throw new Error("That role doesn't exist any more.");
    if (!before && roles.length >= MAX_ROLES)
      throw new Error(`A workspace can have ${MAX_ROLES} roles. Delete one first.`);
    const others = roles.filter((r) => r.id !== before?.id);
    if (others.some((r) => r.name.toLowerCase() === data.name.toLowerCase()))
      throw new Error(`You already have a role called ${data.name}.`);

    // Which Discord role it uses: one they picked, the one the bot made before, or a new one.
    let discordRole: string | null = null;
    let made = false;
    if (data.inDiscord && data.useDiscordRole) {
      const known = (ws as { discord_roles?: { id: string }[] | null } | null)?.discord_roles ?? [];
      if (!known.some((r) => r.id === data.useDiscordRole))
        throw new Error("That role isn't in your Discord server any more. Pick another one.");
      const taken = others.find((r) => r.discord_role_id === data.useDiscordRole);
      if (taken) throw new Error(`${taken.name} already uses that Discord role.`);
      discordRole = data.useDiscordRole;
      made = before?.discord_role_id === discordRole && before.created_by_mantra;
    } else if (data.inDiscord && before?.created_by_mantra) {
      discordRole = before.discord_role_id;
      made = true;
    }
    // Only roles the bot made itself are ever deleted from Discord.
    const remove =
      before?.created_by_mantra && before.discord_role_id && before.discord_role_id !== discordRole
        ? [before.discord_role_id]
        : [];

    const values = {
      name: data.name,
      color: data.color,
      hoist: data.hoist,
      ranks: [...new Set(data.ranks)].sort((a, b) => b - a),
      perms: [...new Set(data.perms)],
      in_discord: data.inDiscord,
      discord_role_id: discordRole,
      created_by_mantra: made,
      sync_note: null,
      updated_at: new Date().toISOString(),
    };
    const roleId = before?.id ?? crypto.randomUUID();
    const saved = before
      ? await db.from("workspace_roles").update(values).eq("id", roleId).eq("workspace_id", data.id)
      : await db.from("workspace_roles").insert({ id: roleId, workspace_id: data.id, ...values });
    if (saved.error?.code === "23505")
      throw new Error(`You already have a role called ${data.name}.`);
    if (saved.error) fail(saved.error, "The role could not be saved.");

    // Only people who are in this workspace can be given a role by hand.
    const [members, given] = await Promise.all([
      data.people.length
        ? db
            .from("workspace_members")
            .select("user_id")
            .eq("workspace_id", data.id)
            .in("user_id", data.people)
        : { data: [], error: null },
      db.from("workspace_role_members").select("user_id").eq("role_id", roleId),
    ]);
    if (members.error || given.error)
      fail(members.error ?? given.error, "The role was saved, but not who has it. Try again.");
    const want = new Set(((members.data ?? []) as { user_id: string }[]).map((m) => m.user_id));
    const have = new Set(((given.data ?? []) as { user_id: string }[]).map((m) => m.user_id));
    const add = [...want].filter((u) => !have.has(u));
    const drop = [...have].filter((u) => !want.has(u));
    if (add.length) {
      const { error } = await db.from("workspace_role_members").insert(
        add.map((user_id) => ({
          role_id: roleId,
          workspace_id: data.id,
          user_id,
          added_by: context.userId,
        })),
      );
      if (error) fail(error, "The role was saved, but not who has it. Try again.");
    }
    if (drop.length) {
      const { error } = await db
        .from("workspace_role_members")
        .delete()
        .eq("role_id", roleId)
        .in("user_id", drop);
      if (error) fail(error, "The role was saved, but not who has it. Try again.");
    }
    const sync = data.inDiscord || remove.length > 0;
    return { roleId, syncing: sync ? await queueSync(db, data.id, remove) : false };
  });

export const deleteRole = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, roleId: id }))
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    await requirePerm(db, data.id, context.userId, "admin");
    const { data: row, error: readError } = await db
      .from("workspace_roles")
      .select("discord_role_id, created_by_mantra")
      .eq("id", data.roleId)
      .eq("workspace_id", data.id)
      .maybeSingle();
    if (readError) fail(readError, "The role could not be deleted.");
    if (!row) return { ok: true };
    const { error } = await db
      .from("workspace_roles")
      .delete()
      .eq("id", data.roleId)
      .eq("workspace_id", data.id);
    if (error) fail(error, "The role could not be deleted.");
    const r = row as { discord_role_id: string | null; created_by_mantra: boolean };
    if (r.created_by_mantra && r.discord_role_id) await queueSync(db, data.id, [r.discord_role_id]);
    return { ok: true };
  });

/** The "Update Discord now" button. */
export const syncRoles = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    if (!(await queueSync(context.supabase, data.id)))
      throw new Error("Connect the Discord bot first.");
    return { ok: true };
  });
