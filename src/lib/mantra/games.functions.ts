import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireMantraAuth } from "../mantra-auth.server";
import { memberPerms, requirePerm } from "./access.server";
import { fail, loadPeople, type Db } from "./people.server";
import { fetchGameByPlace, fetchGroupGames, type RobloxGame } from "./roblox.server";
import { readPlaces } from "./games.server";
import { limit } from "./rate-limit.server";

// The workspace's Roblox games, and which staff are in them right now. The activity script in each
// game reports its server about once a minute.

const id = z.string().uuid();
const LIVE_MS = 150_000;
export type PlaceKind = "main" | "training" | "application" | "other";
export interface GamePlace {
  universeId: number;
  placeId: number;
  name: string;
  kind: PlaceKind;
  /** The script in this game has reported at least once. */
  connected: boolean;
}
export interface GameServer {
  id: string;
  placeId: number;
  total: number;
  isPrivate: boolean;
  staff: { id: number; name: string; rank: string | null; avatar: string | null }[];
}
export const gamesNow = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }) => {
    const db = context.supabase;
    const { role, perms } = await memberPerms(db, data.id, context.userId);
    if (!role) throw new Error("Workspace not found, or you are not a member.");
    const [places, live, people] = await Promise.all([
      readPlaces(db, data.id),
      db
        .from("game_servers")
        .select("*")
        .eq("workspace_id", data.id)
        .gte("seen_at", new Date(Date.now() - LIVE_MS).toISOString())
        .limit(500),
      loadPeople(data.id),
    ]);
    const byRoblox = new Map(people.flatMap((p) => (p.robloxId ? [[p.robloxId, p] as const] : [])));
    const servers = (live.data ?? []) as unknown as {
      server_id: string;
      universe_id: number;
      place_id: number;
      total: number;
      staff: number[];
      is_private: boolean;
    }[];
    return {
      canManage: perms.admin,
      places: places.map((p) => ({
        ...p,
        servers: servers
          .filter((s) => Number(s.universe_id) === p.universeId)
          .map((s): GameServer => ({
            id: s.server_id,
            placeId: Number(s.place_id),
            total: s.total,
            isPrivate: s.is_private,
            staff: s.staff.flatMap((n) => {
              const who = byRoblox.get(Number(n));
              return who
                ? [{ id: Number(n), name: who.name, rank: who.rank, avatar: who.avatar }]
                : [];
            }),
          }))
          .sort((a, b) => b.staff.length - a.staff.length || b.total - a.total),
      })),
    };
  });

/** The group's own games, to pick from. */
export const groupGames = createServerFn({ method: "GET" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id }))
  .handler(async ({ context, data }): Promise<RobloxGame[]> => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    const { data: ws } = await context.supabase
      .from("workspaces")
      .select("roblox_group_id")
      .eq("id", data.id)
      .maybeSingle();
    const group = (ws as { roblox_group_id: string | null } | null)?.roblox_group_id;
    if (!group) return [];
    return fetchGroupGames(String(group)).catch(() => []);
  });

/** Picks a game for a job, from the group's list or by its Roblox link. */
export const saveGame = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(
    z.object({
      id,
      kind: z.enum(["main", "training", "application", "other"]),
      placeId: z.number().int().positive().optional(),
      link: z.string().trim().max(300).optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    limit("game-place", 20, 5, context.userId);
    const place =
      data.placeId?.toString() ??
      /(?:roblox\.com\/(?:[a-z-]+\/)?games\/|^)(\d{3,15})(?:\D|$)/i.exec(data.link ?? "")?.[1];
    if (!place) throw new Error("Paste the link of the game's Roblox page.");
    const game = await fetchGameByPlace(place).catch(() => {
      throw new Error("That Roblox game could not be found. Check the link.");
    });
    const db = context.supabase;
    // One game per job. The one that had it stays in the list as "other".
    if (data.kind !== "other") {
      const { error } = await db
        .from("game_places")
        .update({ kind: "other" })
        .eq("workspace_id", data.id)
        .eq("kind", data.kind);
      if (error) fail(error, "The game could not be saved.");
    }
    const { error } = await db.from("game_places").upsert(
      {
        workspace_id: data.id,
        universe_id: game.universeId,
        place_id: game.placeId,
        name: game.name,
        kind: data.kind,
      },
      { onConflict: "workspace_id,universe_id" },
    );
    if (error) fail(error, "The game could not be saved.");
    return { name: game.name };
  });

export const removeGame = createServerFn({ method: "POST" })
  .middleware([requireMantraAuth])
  .inputValidator(z.object({ id, universeId: z.number().int().positive() }))
  .handler(async ({ context, data }) => {
    await requirePerm(context.supabase, data.id, context.userId, "admin");
    for (const t of ["game_servers", "game_places"] as const) {
      const { error } = await context.supabase
        .from(t)
        .delete()
        .eq("workspace_id", data.id)
        .eq("universe_id", data.universeId);
      if (error) fail(error, "The game could not be removed.");
    }
    return { ok: true };
  });
