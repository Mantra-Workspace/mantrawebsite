import { describe, expect, it } from "vitest";
import {
  accessOf,
  actionFits,
  behindUnit,
  canTake,
  devicesOf,
  FRESHWAY_OWNER_ROBLOX_ID,
  FRESHWAY_PLACE_ID,
  GAMES,
  gameOf,
  mayUse,
  orderStatus,
  orderText,
  orderTone,
  placeFrom,
  slidesBody,
  syncBody,
  unitActions,
  unitsOf,
  versionText,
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

describe("the games on the network", () => {
  it("are told apart, and old rows belong to FreshWay Shopping", () => {
    expect(gameOf(73051338329678)?.name).toBe("Training Centre");
    expect(gameOf(null)?.place).toBe(FRESHWAY_PLACE_ID);
    expect(gameOf(1)).toBeNull();
    expect(new Set(GAMES.map((g) => g.place)).size).toBe(GAMES.length);
  });
  it("are named in the history", () => {
    expect(orderText(order({ place: 73051338329678 }))).toBe(
      "Restarted the network on all Training Centre servers",
    );
    expect(orderText(order({ place: FRESHWAY_PLACE_ID }))).toBe(
      "Restarted the network on all servers",
    );
  });
});

it("says how far a new version has come", () => {
  expect(versionText(12, [])).toMatch(/^No servers/);
  expect(versionText(12, [12])).toBe("The server runs it.");
  expect(versionText(12, [12, 12])).toBe("All 2 servers run it.");
  expect(versionText(12, [11, 12])).toMatch(/^1 of 2 servers/);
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

describe("slides from the games", () => {
  const from = { place: FRESHWAY_PLACE_ID, server: "12345678" };
  const put = { id: "12345678-abcd", name: "Test", updated: 5, slides: [{ items: [] }] };
  it("take one thing at a time", () => {
    expect(slidesBody.safeParse({ ...from, since: 0 }).success).toBe(true);
    expect(slidesBody.safeParse({ ...from, put }).success).toBe(true);
    expect(slidesBody.safeParse(from).success).toBe(false);
    expect(slidesBody.safeParse({ ...from, since: 0, put }).success).toBe(false);
  });
  it("read an empty list as empty and refuse odd names for a deck", () => {
    expect(slidesBody.parse({ ...from, put: { ...put, slides: {} } }).put?.slides).toEqual([]);
    expect(slidesBody.safeParse({ ...from, put: { ...put, id: "live" } }).success).toBe(false);
    expect(slidesBody.safeParse({ ...from, put: { ...put, id: "sounds" } }).success).toBe(false);
    const sounds = {
      at: 5,
      off: false,
      list: [{ id: "123456", name: "Bell" }],
      uses: { Press: "123456" },
    };
    expect(slidesBody.parse({ ...from, sounds }).sounds).toEqual(sounds);
    expect(slidesBody.parse({ ...from, sounds: { ...sounds, list: {}, uses: [] } }).sounds).toEqual(
      {
        at: 5,
        off: false,
        list: [],
        uses: {},
      },
    );
  });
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

describe("racks, senders and receivers", () => {
  const unit = {
    key: "Sender 1",
    name: "Sender 1",
    kind: "Sender" as const,
    detail: "Sends to the checkouts",
    state: "Online",
    facts: [["Sent", "12"]] as [string, string][],
  };
  const device = { id: "10.20.1.1", name: "Register 1", group: "Registers", state: "Online" };
  it("only offer the buttons that work", () => {
    expect(unitActions(unit)).toEqual(["restart", "off"]);
    expect(unitActions({ ...unit, state: "Switched off" })).toEqual(["on"]);
    expect(unitActions({ ...unit, key: "Fire", kind: "Server" })).toEqual(["restart"]);
    expect(unitActions({ ...unit, key: "Problems", kind: "Problems" })).toEqual(["fix"]);
    expect(actionFits("units", "hold")).toBe(false);
    expect(actionFits("server", "hold")).toBe(true);
  });
  it("read old and new reports", () => {
    expect(devicesOf([device])).toEqual([device]);
    expect(unitsOf([device])).toEqual([]);
    expect(devicesOf({ devices: [device], units: [unit] })).toEqual([device]);
    expect(unitsOf({ devices: [device], units: [unit] })).toEqual([unit]);
    expect(devicesOf(null)).toBeNull();
  });
  it("know their devices", () => {
    const list = [
      { ...device, server: "FreshWay", via: "Sender 1" },
      { ...device, id: "2", server: "FreshWay", via: "Sender 2" },
      { ...device, id: "3", server: "Fire" },
    ];
    expect(behindUnit(unit, list)).toHaveLength(1);
    expect(behindUnit({ key: "FreshWay", kind: "Server" }, list)).toHaveLength(2);
    expect(behindUnit({ key: "Fire", kind: "Server" }, list)).toHaveLength(0);
  });
  it("read well in the history", () => {
    const o = { server_id: "server-1", target: "Sender 1", target_name: "Sender 1" };
    expect(orderText(order({ ...o, target_kind: "unit" }))).toBe("Restarted Sender 1");
    expect(
      orderText(order({ ...o, target_kind: "units", target_name: "Senders", action: "off" })),
    ).toBe("Switched off all senders");
  });
});
