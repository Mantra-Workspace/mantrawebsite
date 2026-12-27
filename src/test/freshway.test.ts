import { describe, expect, it } from "vitest";
import {
  accessOf,
  canTake,
  FRESHWAY_OWNER_ROBLOX_ID,
  mayUse,
  orderStatus,
  placeFrom,
  syncBody,
  type OrderRow,
} from "@/lib/mantra/freshway";

const now = Date.parse("2026-12-27T12:00:00Z");
const ago = (s: number) => new Date(now - s * 1000).toISOString();
const order = (o: Partial<OrderRow> = {}): OrderRow => ({
  id: "a",
  action: "restart",
  by_name: "Ram",
  taken_at: null,
  result: null,
  created_at: ago(10),
  ...o,
});

describe("who may open the page", () => {
  it("only lets in the owner and people on the list", () => {
    expect(accessOf(FRESHWAY_OWNER_ROBLOX_ID, null)).toBe("owner");
    expect(accessOf("1", null)).toBeNull();
    expect(accessOf(undefined, undefined)).toBeNull();
    expect(accessOf("1", { can_control: false })).toBe("view");
    expect(accessOf("1", { can_control: true })).toBe("control");
  });
});

describe("orders", () => {
  it("go to one server, and to another if that one never answers", () => {
    expect(canTake(order(), now)).toBe(true);
    expect(canTake(order({ taken_at: ago(5) }), now)).toBe(false);
    expect(canTake(order({ created_at: ago(120), taken_at: ago(100) }), now)).toBe(true);
    expect(canTake(order({ result: "All" }), now)).toBe(false);
    expect(canTake(order({ created_at: ago(400) }), now)).toBe(false);
  });
  it("say how they went", () => {
    expect(orderStatus(order(), now)).toBe("Waiting for a server");
    expect(orderStatus(order({ result: "All" }), now)).toBe("Done");
    expect(orderStatus(order({ created_at: ago(400) }), now)).toBe("No server answered");
  });
});

describe("who may use the systems", () => {
  const list = [
    { kind: "game" as const, roblox_id: 10 },
    { kind: "user" as const, roblox_id: 20 },
  ];
  it("only allows games and owners on the list", () => {
    expect(mayUse(list, 10, null)).toBe(true);
    expect(mayUse(list, 11, 20)).toBe(true);
    expect(mayUse(list, 20, 10)).toBe(false);
    expect(mayUse(list, 11, null)).toBe(false);
    expect(mayUse([], 10, 20)).toBe(false);
  });
  it("reads the number out of a link", () => {
    expect(placeFrom("https://www.roblox.com/games/118904838373340/Leafley")).toBe(
      "118904838373340",
    );
    expect(placeFrom("roblox.com/de/games/123456")).toBe("123456");
    expect(placeFrom(" 123456 ")).toBe("123456");
    expect(placeFrom("https://evil.test/123456")).toBeNull();
  });
});

it("refuses broken reports", () => {
  const good = {
    place: 1,
    server: "12345678",
    version: 1,
    players: 1,
    max: 30,
    uptime: 5.7,
    off: false,
    devices: 3,
    online: 2,
  };
  expect(syncBody.parse(good)).toMatchObject({ uptime: 5, problems: [], closing: false });
  expect(syncBody.safeParse({ ...good, players: -1 }).success).toBe(false);
  expect(syncBody.safeParse({ ...good, done: { id: "x", result: "All" } }).success).toBe(false);
});
