import { describe, expect, it } from "vitest";
import {
  type AgreementStatus,
  DEFAULT_AGREEMENT,
  isDrawn,
  onePerPerson,
  signaturePath,
  TICKS,
} from "@/lib/mantra/agreements";

describe("team agreement", () => {
  it("says there are no payments, in the text and above the signature", () => {
    expect(DEFAULT_AGREEMENT.body).toContain("There are no payments right now.");
    expect(TICKS.join()).toContain("no payments right now");
  });
  it("asks for 13 or older and nothing about 18", () => {
    const all = DEFAULT_AGREEMENT.body + TICKS.join();
    expect(all).toContain("at least 13");
    expect(all).not.toMatch(/18|parent|guardian/);
  });
  it("fits in the editor", () => {
    expect(DEFAULT_AGREEMENT.body.length).toBeLessThan(30000);
    expect(DEFAULT_AGREEMENT.title.length).toBeLessThanOrEqual(100);
  });
  it("shows someone who signed again only once", () => {
    const row = (id: string, user_id: string, status: AgreementStatus) => ({ id, user_id, status });
    const ids = (rows: ReturnType<typeof row>[]) => onePerPerson(rows).map((r) => r.id);
    expect(
      ids([row("3", "a", "signed"), row("2", "b", "signed"), row("1", "a", "signed")]),
    ).toEqual(["3", "2"]);
    expect(ids([row("2", "a", "waiting"), row("1", "a", "signed")])).toEqual(["2"]);
    expect(ids([row("2", "a", "cancelled"), row("1", "a", "signed")])).toEqual(["1"]);
    expect(ids([row("2", "a", "cancelled"), row("1", "a", "declined")])).toEqual(["2"]);
  });
  it("draws strokes and dots", () => {
    expect(
      signaturePath([
        [1, 2, 3, 4],
        [9, 9],
      ]),
    ).toBe("M1 2L3 4M9 9h1");
    expect(signaturePath([])).toBe("");
  });
  it("doesn't take one stray tap for a signature", () => {
    expect(isDrawn([[5, 5]])).toBe(false);
    expect(isDrawn([Array.from({ length: 16 }, (_, i) => i)])).toBe(true);
  });
});
