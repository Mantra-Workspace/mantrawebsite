import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { requirePerm, requireRole } from "./access.server";
import { freeName, ROLE_PERMS, type WorkspaceRole } from "./roles";
import type { Perm } from "./perms";
import type { serviceClient } from "./service.server";

type Db = ReturnType<typeof serviceClient>;
type PgError = { code?: string } | null;
const id = z.string().uuid();
// As many as a Discord server can have.
const MAX_ROLES = 250;

const missing = (e: PgError) => ["42P01", "PGRST205"].includes(e?.code ?? "");
function fail(error: PgError, fallback: string): never {
  if (missing(error)) throw new Error("Mantra database update pending: apply docs/database.sql.");
  throw new Error(fallback);
}

type Row = Omit<WorkspaceRole, "people" | "discord_people">;

/** Splits a long list, so one request never gets too big. */
const chunks = <T>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );

type Holder = { role_id: string; discord_id: string };

/** Which of these Discord accounts have a role that was copied from Discord. */
async function holdersAmong(db: Db, workspaceId: string, discordIds: string[]) {
  const found = await Promise.all(
    chunks(discordIds, 100).map(async (ids) => {
      const out: Holder[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await db
          .from("workspace_role_holders")
          .select("role_id, discord_id")
          .eq("workspace_id", workspaceId)
          .in("discord_id", ids)
          .order("role_id")
          .order("discord_id")
          .range(from, from + 999);
        if (error) fail(error, "Roles could not be loaded.");
        out.push(...((data ?? []) as Holder[]));
        if ((data?.length ?? 0) < 1000) return out;
      }
    }),
  );
  return found.flat();
}

/** Discord account -> Mantra account, for everyone in the workspace. */
async function membersByDiscord(db: Db, workspaceId: string) {
  const { data: members, error } = await db
    .from("workspace_members")
    .select("user_id")
    .eq("workspace_id", workspaceId);
  if (error) fail(error, "The people in this workspace could not be loaded.");
  const ids = ((members ?? []) as { user_id: string }[]).map((m) => m.user_id);
  const links = await Promise.all(
    chunks(ids, 100).map((some) =>
      db.from("verified_accounts").select("discord_id, user_id").in("user_id", some),
    ),
  );
  return new Map(
    links
      .flatMap((l) => (l.data ?? []) as { discord_id: string; user_id: string }[])
      .map((l) => [l.discord_id, l.user_id]),
  );
}

/** Every role in the workspace, and who was given each one by hand. */
export const listRoles = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    await requireRole(context.supabase, data.id, context.userId, "staff");
    const [roles, people] = await Promise.all([
      context.supabase
        .from("workspace_roles")
        // Everything, because from_discord only exists after the v15 update.
        .select("*")
        .eq("workspace_id", data.id)
        .order("created_at"),
      context.supabase
        .from("workspace_role_members")
        .select("role_id, user_id")
        .eq("workspace_id", data.id),
    ]);
    const error = roles.error ?? people.error;
    // The page explains what to do when the tables aren't there yet.
    if (missing(error)) return { ready: false, canCopy: false, roles: [] as WorkspaceRole[] };
    if (error) fail(error, "Roles could not be loaded.");
    const rows = (roles.data ?? []) as Row[];
    const given = (people.data ?? []) as { role_id: string; user_id: string }[];
    const inDiscord = new Map<string, string[]>();
    let canCopy = true;
    if (rows.some((r) => r.from_discord)) {
      const [linked, staff] = await Promise.all([
        membersByDiscord(context.supabase, data.id),
        context.supabase
          .from("staff_members")
          .select("discord_id")
          .eq("workspace_id", data.id)
          .not("discord_id", "is", null),
      ]);
      const ids = new Set([
        ...linked.keys(),
        ...((staff.data ?? []) as { discord_id: string }[]).map((x) => x.discord_id),
      ]);
      for (const h of await holdersAmong(context.supabase, data.id, [...ids])) {
        const user = linked.get(h.discord_id);
        if (user) given.push({ role_id: h.role_id, user_id: user });
        inDiscord.set(h.role_id, [...(inDiscord.get(h.role_id) ?? []), h.discord_id]);
      }
    } else {
      const probe = await context.supabase
        .from("workspace_role_holders")
        .select("role_id")
        .limit(1);
      canCopy = !missing(probe.error);
    }
    return {
      ready: true,
      /** False until the v15 database update is there. */
      canCopy,
      roles: rows.map((r): WorkspaceRole => ({
        id: r.id,
        name: r.name,
        color: r.color,
        hoist: r.hoist,
        ranks: r.ranks,
        perms: r.perms,
        in_discord: r.in_discord,
        discord_role_id: r.discord_role_id,
        created_by_mantra: r.created_by_mantra,
        sync_note: r.sync_note,
        from_discord: !!r.from_discord,
        discord_count: r.discord_count ?? null,
        people: given.filter((g) => g.role_id === r.id).map((g) => g.user_id),
        discord_people: inDiscord.get(r.id) ?? [],
      })),
    };
  });

/** Asks the bot to make the Discord roles match. False when no bot is connected. */
async function queueSync(
  db: Db,
  workspaceId: string,
  remove: string[] = [],
  kind: "workspace_roles" | "import_roles" = "workspace_roles",
) {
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
      .eq("kind", kind)
      .eq("status", "pending")
      .limit(1);
    if (waiting?.length) return true;
  }
  const { error } = await db
    .from("bot_jobs")
    .insert({ workspace_id: workspaceId, kind, payload: { remove }, status: "pending" });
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
      db.from("workspace_roles").select("*").eq("workspace_id", data.id),
    ]);
    if (all.error) fail(all.error, "The role could not be saved.");
    const roles = (all.data ?? []) as Row[];
    const before = data.roleId ? roles.find((r) => r.id === data.roleId) : null;
    if (data.roleId && !before) throw new Error("That role doesn't exist any more.");
    if (before?.from_discord) {
      // Discord decides the rest: its name, its colour and who has it.
      const { error } = await db
        .from("workspace_roles")
        .update({ perms: [...new Set(data.perms)], updated_at: new Date().toISOString() })
        .eq("id", before.id)
        .eq("workspace_id", data.id);
      if (error) fail(error, "The role could not be saved.");
      return { roleId: before.id, syncing: false };
    }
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
    const db = context.supabase;
    await requirePerm(db, data.id, context.userId, "admin");
    if (!(await queueSync(db, data.id))) throw new Error("Connect the Discord bot first.");
    // Fails before the v15 update, and then there is nothing to copy either.
    const { data: copied } = await db
      .from("workspace_roles")
      .select("id")
      .eq("workspace_id", data.id)
      .eq("from_discord", true)
      .limit(1);
    if (copied?.length) await queueSync(db, data.id, [], "import_roles");
    return { ok: true };
  });

/** Copies roles from the Discord server. The bot then fills in who has each one. */
export const copyDiscordRoles = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      roleIds: z
        .array(z.string().regex(/^\d{17,20}$/))
        .min(1)
        .max(MAX_ROLES),
    }),
  )
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    await requirePerm(db, data.id, context.userId, "admin");
    const [{ data: ws }, all] = await Promise.all([
      db
        .from("workspaces")
        .select("discord_roles, bot_connected_at")
        .eq("id", data.id)
        .maybeSingle(),
      db.from("workspace_roles").select("*").eq("workspace_id", data.id),
    ]);
    if (all.error) fail(all.error, "The roles could not be added.");
    const w = ws as {
      discord_roles: { id: string; name: string; color?: number; position?: number }[] | null;
      bot_connected_at: string | null;
    } | null;
    if (!w?.bot_connected_at) throw new Error("Connect the Discord bot first.");
    const have = (all.data ?? []) as Row[];
    const used = new Set(have.map((r) => r.discord_role_id));
    const picked = (w.discord_roles ?? [])
      .filter((r) => data.roleIds.includes(r.id) && !used.has(r.id) && r.name !== "@everyone")
      .sort((a, b) => (b.position ?? 0) - (a.position ?? 0));
    if (!picked.length) throw new Error("Those roles are already here, or gone from Discord.");
    if (have.length + picked.length > MAX_ROLES)
      throw new Error(`A workspace can have ${MAX_ROLES} roles. Pick fewer, or delete some first.`);
    const names = have.map((r) => r.name);
    const now = Date.now();
    const rows = picked.map((r, i) => {
      const name = freeName(r.name, names);
      names.push(name);
      return {
        workspace_id: data.id,
        name,
        color: r.color ?? 0,
        hoist: false,
        ranks: [],
        perms: [],
        in_discord: false,
        from_discord: true,
        discord_role_id: r.id,
        created_by_mantra: false,
        // Keeps the order they have in Discord.
        created_at: new Date(now + i).toISOString(),
      };
    });
    const { error } = await db.from("workspace_roles").insert(rows);
    if (["PGRST204", "42703"].includes(error?.code ?? ""))
      throw new Error("Mantra database update pending: apply docs/database.sql.");
    if (error?.code === "23505") throw new Error("Some of those were just added. Try again.");
    if (error) fail(error, "The roles could not be added.");
    await queueSync(db, data.id, [], "import_roles");
    return { added: rows.length };
  });

export type RoleHolder = { discordId: string; name: string; avatar: string | null; here: boolean };

/** Everyone who has a role that was copied from Discord. "here" means they're in this workspace. */
export const listRoleHolders = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, roleId: id }))
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    await requirePerm(db, data.id, context.userId, "admin");
    const [held, linked] = await Promise.all([
      db
        .from("workspace_role_holders")
        .select("discord_id, name, avatar_url")
        .eq("workspace_id", data.id)
        .eq("role_id", data.roleId)
        .order("name")
        .limit(1000),
      membersByDiscord(db, data.id),
    ]);
    if (held.error) fail(held.error, "The people with this role could not be loaded.");
    return (
      (held.data ?? []) as { discord_id: string; name: string; avatar_url: string | null }[]
    ).map((h): RoleHolder => ({
      discordId: h.discord_id,
      name: h.name,
      avatar: h.avatar_url,
      here: linked.has(h.discord_id),
    }));
  });
