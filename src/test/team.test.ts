import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { pieces, typingName } from "@/lib/mantra/chat-text";
import { attendanceOf, checkRule, mergePeople, type AttendanceRow } from "@/lib/mantra/people";
import { MAX_OWN_BYTES, readSettings, START_SETTINGS } from "@/lib/mantra/sounds";
import { voicePass, voiceReady } from "@/lib/mantra/voice.server";
import { lastWeek } from "@/lib/mantra/week";

const roster = (roblox: number | null, discord: string | null, name: string, rank = 10) => ({
  id: `row-${name}`,
  roblox_user_id: roblox,
  roblox_username: name,
  display_name: null,
  rank_number: rank,
  rank_name: "Staff",
  status: "active" as const,
  discord_id: discord,
});

describe("people", () => {
  it("joins a roster row and an account through Discord", () => {
    const [p, ...rest] = mergePeople(
      [roster(null, "77", "Sam")],
      [{ user_id: "acc", role: "staff" }],
      [],
      [{ user_id: "acc", roblox_user_id: 5, discord_id: "77" }],
    );
    expect(rest).toHaveLength(0);
    expect(p).toMatchObject({ key: "d77", userId: "acc", robloxId: 5 });
    expect(p!.keys).toEqual(expect.arrayContaining(["d77", "r5", "uacc"]));
  });
  it("keeps two people apart and sorts by rank", () => {
    const all = mergePeople([roster(1, null, "Low", 1), roster(2, null, "High", 9)], [], [], []);
    expect(all.map((p) => p.name)).toEqual(["High", "Low"]);
  });
  it("counts a sign-up without a mark as missed, only when attendance was taken", () => {
    const p = { ...mergePeople([roster(1, null, "Sam")], [], [], [])[0]!, userId: "acc" };
    const row = (session_id: string, person: string, status: AttendanceRow["status"]) =>
      ({ session_id, person, status }) as AttendanceRow;
    const sessions = ["a", "b", "c"].map((id) => ({ id, slots: [{ user_id: "acc" }] }));
    const r = attendanceOf(p, sessions, [row("a", "r1", "late"), row("b", "r9", "present")]);
    expect(r).toEqual({ signedUp: 2, came: 1, late: 1, missed: 1, excused: 0 });
  });
});

describe("promotion rules", () => {
  const rule = {
    id: "x",
    name: "x",
    from_rank: null,
    to_rank: null,
    weeks: 3,
    clean_days: 30,
    training_ids: ["t"],
    min_attended: 0,
  };
  const now = Date.UTC(2026, 11, 23);
  const facts = {
    streak: 3,
    quota: 10,
    lastWarning: null as string | null,
    passed: new Set(["t"]),
    trainings: [{ id: "t", name: "Basic" }],
    attended: 0,
  };
  it("is ready when everything is met", () =>
    expect(checkRule(rule, facts, now).every((c) => c.ok)).toBe(true));
  it("a recent warning blocks it, an old one doesn't", () => {
    const at = (d: number) => new Date(now - d * 86400000).toISOString();
    expect(checkRule(rule, { ...facts, lastWarning: at(5) }, now)[1]!.ok).toBe(false);
    expect(checkRule(rule, { ...facts, lastWarning: at(31) }, now)[1]!.ok).toBe(true);
  });
  it("without a weekly goal, weeks can't be met", () =>
    expect(checkRule(rule, { ...facts, quota: 0 }, now)[0]!.ok).toBe(false));
});

describe("last week", () => {
  it("is the full week before, also on a Sunday and a Monday", () => {
    expect(lastWeek(Date.UTC(2026, 11, 20, 23)).week).toBe("2026-12-07");
    expect(lastWeek(Date.UTC(2026, 11, 21)).week).toBe("2026-12-14");
  });
});

describe("messages", () => {
  it("only links web addresses, and leaves the full stop out", () => {
    const p = pieces("See https://a.com/b. javascript:alert(1) <b>", []);
    expect(p.filter((x) => x.kind === "link").map((x) => x.text)).toEqual(["https://a.com/b"]);
    expect(p.map((x) => x.text).join("")).toBe("See https://a.com/b. javascript:alert(1) <b>");
  });
  it("finds the longest name, not half of one", () => {
    const names = pieces("@Sam @SamCarter @Samuel", ["Sam", "SamCarter"]).filter(
      (x) => x.kind === "name",
    );
    expect(names.map((x) => x.text)).toEqual(["@Sam", "@SamCarter"]);
  });
  it("knows which name is being typed", () => {
    expect(typingName("Hi @sa", 6)).toEqual({ query: "sa", start: 3 });
    expect(typingName("me@sa", 5)).toBeNull();
  });
});

describe("sound settings", () => {
  it("survives rubbish and refuses own sounds that aren't audio", () => {
    expect(readSettings("{oops")).toEqual(START_SETTINGS);
    const s = readSettings(
      JSON.stringify({
        volume: 9,
        sounds: { message: "own", join: "nope" },
        own: { message: { name: "x", url: "https://evil.example/x.mp3" } },
      }),
    );
    expect(s.volume).toBe(1);
    expect(s.sounds).toEqual(START_SETTINGS.sounds);
    expect(s.own).toEqual({});
    expect(MAX_OWN_BYTES).toBeLessThan(1_000_000);
  });
});

describe("voice pass", () => {
  const keys = ["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"] as const;
  const before = keys.map((k) => process.env[k]);
  beforeEach(() => {
    process.env["LIVEKIT_URL"] = "wss://voice.example";
    process.env["LIVEKIT_API_KEY"] = "key";
    process.env["LIVEKIT_API_SECRET"] = "secret";
  });
  afterEach(() =>
    keys.forEach((k, i) => {
      if (before[i] === undefined) delete process.env[k];
      else process.env[k] = before[i];
    }),
  );
  it("is short, for one room, and only for a microphone", async () => {
    const { token } = await voicePass("mantra-1", "me", "Zoë", undefined, 1_000_000);
    const body = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"));
    expect(body).toMatchObject({ iss: "key", sub: "me", name: "Zoë", exp: 1090 });
    expect(body.video).toMatchObject({ room: "mantra-1", canPublishSources: ["microphone"] });
    expect(body.video.roomAdmin).toBeUndefined();
    expect(token).not.toContain("secret");
  });
  it("leaves out what a host switched off", async () => {
    const { token } = await voicePass("r", "me", "Sam", { talk: false, hear: true });
    const body = JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"));
    expect(body.video).toMatchObject({ canPublish: false, canSubscribe: true });
  });
  it("refuses an unprotected address or a missing key", async () => {
    process.env["LIVEKIT_URL"] = "ws://voice.example";
    expect(voiceReady()).toBe(false);
    await expect(voicePass("r", "u", "n")).rejects.toThrow("switched on");
  });
});
