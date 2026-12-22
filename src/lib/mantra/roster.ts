/**
 * Roblox lets one person hold several ranks in a group, so a roster can list them more than
 * once. Keeps one row per person: their highest rank. The database refuses a save that has
 * the same person twice.
 */
export function onePerPerson<T extends { roblox_user_id: number | null; rank_number: number }>(
  rows: T[],
): T[] {
  const best = new Map<number | T, T>();
  for (const row of rows) {
    const had = best.get(row.roblox_user_id ?? row);
    if (!had || row.rank_number > had.rank_number) best.set(row.roblox_user_id ?? row, row);
  }
  return [...best.values()];
}
