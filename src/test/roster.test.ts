import { describe, expect, it } from "vitest";
import { onePerPerson } from "@/lib/mantra/roster";

describe("onePerPerson", () => {
  it("keeps each person once, at their highest rank", () => {
    const rows = [
      { roblox_user_id: 1, rank_number: 10 },
      { roblox_user_id: 2, rank_number: 50 },
      { roblox_user_id: 1, rank_number: 200 },
      { roblox_user_id: 1, rank_number: 30 },
    ];
    expect(onePerPerson(rows)).toEqual([
      { roblox_user_id: 1, rank_number: 200 },
      { roblox_user_id: 2, rank_number: 50 },
    ]);
  });
});
