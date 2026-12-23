import type { GamePlace, PlaceKind } from "./games.functions";
import { fail, type Db } from "./people.server";

interface PlaceRow {
  universe_id: number;
  place_id: number;
  name: string;
  kind: PlaceKind;
  script_seen_at: string | null;
}

export async function readPlaces(db: Db, ws: string): Promise<GamePlace[]> {
  const { data, error } = await db
    .from("game_places")
    .select("*")
    .eq("workspace_id", ws)
    .order("created_at");
  if (error) fail(error, "The games could not be loaded.");
  const order: PlaceKind[] = ["main", "training", "application", "other"];
  return (data as unknown as PlaceRow[])
    .map((p) => ({
      universeId: Number(p.universe_id),
      placeId: Number(p.place_id),
      name: p.name,
      kind: p.kind,
      connected: !!p.script_seen_at,
    }))
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}
