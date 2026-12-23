import { mergePeople, type Person } from "./people";
import { serviceClient } from "./service.server";

export type Db = ReturnType<typeof serviceClient>;
export type Ctx = {
  supabase: Db;
  userId: string;
  user: { user_metadata?: Record<string, unknown> };
};

type PgError = { code?: string; message?: string } | null;
/** Turns a database error into something a person can read. */
export function fail(error: PgError, fallback = "That did not work. Try again."): never {
  const code = error?.code ?? "";
  if (["42P01", "PGRST205", "PGRST202", "42703", "PGRST204", "42883"].includes(code))
    throw new Error("Mantra database update pending: run docs/setup-all.sql in Supabase.");
  if (code === "P0001" && error?.message) throw new Error(error.message);
  throw new Error(fallback);
}

export const nameOf = (ctx: Ctx) =>
  String(
    ctx.user.user_metadata?.["roblox_username"] ??
      ctx.user.user_metadata?.["full_name"] ??
      ctx.user.user_metadata?.["name"] ??
      "Staff",
  ).slice(0, 60);

/** Tell one person something in their Mantra inbox. Never stops the thing that caused it. */
export async function tell(
  userId: string | null | undefined,
  workspaceId: string,
  title: string,
  body: string,
  link: string,
) {
  if (!userId) return;
  try {
    await serviceClient()
      .from("notifications")
      .insert({
        user_id: userId,
        workspace_id: workspaceId,
        kind: "workspace",
        title: title.slice(0, 120),
        body: body.slice(0, 300),
        link,
      });
  } catch {
    /* nice to have */
  }
}

/** Everyone in the workspace: the roster and the people who signed in, each person once. */
export async function loadPeople(workspaceId: string): Promise<Person[]> {
  const db = serviceClient();
  const [roster, members, ws] = await Promise.all([
    db.from("staff_members").select("*").eq("workspace_id", workspaceId).limit(1000),
    db.from("workspace_members").select("*").eq("workspace_id", workspaceId).limit(1000),
    db.from("workspaces").select("owner_id").eq("id", workspaceId).maybeSingle(),
  ]);
  if (roster.error) fail(roster.error, "The team could not be loaded.");
  if (members.error) fail(members.error, "The team could not be loaded.");
  const memberRows = (members.data ?? []) as unknown as {
    user_id: string;
    role: string;
    roblox_user_id?: number | null;
  }[];
  const owner = (ws.data as { owner_id: string } | null)?.owner_id;
  if (owner && !memberRows.some((m) => m.user_id === owner))
    memberRows.push({ user_id: owner, role: "owner" });
  const ids = memberRows.map((m) => m.user_id);
  const [profiles, accounts] = ids.length
    ? await Promise.all([
        db.from("profiles").select("*").in("id", ids),
        db.from("verified_accounts").select("*").in("user_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  return mergePeople(
    (roster.data ?? []) as never,
    memberRows,
    (profiles.data ?? []) as never,
    (accounts.data ?? []) as never,
  );
}
