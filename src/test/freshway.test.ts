import { describe, expect, it } from "vitest";
import {
  accessOf,
  actionFits,
  canTake,
  FRESHWAY_OWNER_ROBLOX_ID,
  mayUse,
  orderStatus,
  orderText,
  orderTone,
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

describe("server and device orders", () => {
  it("only allow what makes sense", () => {
    expect(actionFits("network", "hold")).toBe(false);
    expect(actionFits("server", "fix")).toBe(true);
    expect(actionFits("group", "test")).toBe(false);
    expect(actionFits("device", "test")).toBe(true);
  });
  it("read well in the history", () => {
    const one = { server_id: "server-1", target_kind: "device" as const, target: "10.20.1.2" };
    expect(orderText(order())).toBe("Restarted the network on all servers");
    expect(orderText(order({ server_id: "server-1", action: "off" }))).toBe(
      "Switched off one server",
    );
    expect(orderText(order({ ...one, target_name: "Register 2", action: "hold" }))).toBe(
      "Put on hold: Register 2",
    );
    expect(
      orderText(order({ ...one, target_kind: "group", target_name: "Registers", action: "off" })),
    ).toBe("Switched off all registers");
    expect(orderStatus(order({ ...one, result: "Ping 43" }), now)).toBe("Working, 43 ms");
    expect(orderTone(order({ ...one, result: "Last" }), now)).toBe("bad");
    expect(orderStatus(order(one), now)).toBe("Sending");
  });
  it("only take known answers from the game", () => {
    const good = {
      place: 1,
      server: "12345678",
      version: 1,
      players: 1,
      max: 30,
      uptime: 5,
      off: false,
      devices: 1,
      online: 1,
    };
    const id = "11111111-1111-4111-8111-111111111111";
    expect(syncBody.safeParse({ ...good, results: [{ id, result: "Ping 12" }] }).success).toBe(
      true,
    );
    expect(syncBody.safeParse({ ...good, results: [{ id, result: "<b>" }] }).success).toBe(false);
  });
});
