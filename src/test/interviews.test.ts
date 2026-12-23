import { describe, expect, it } from "vitest";
import { DEFAULT_TRAINING } from "@/lib/mantra/interview-defaults.server";
import { forTrainee, gradeExam, stageOf, suggestedScore } from "@/lib/mantra/interviews";
// @ts-expect-error plain JavaScript, shared with the bot
import { rolesFor } from "../../bot/src/interview-roles.js";

const t = DEFAULT_TRAINING.staff;
const right = Object.fromEntries(t.questions.map((q) => [q.id, q.right]));

describe("interviews", () => {
  it("never sends the right answers or the marking tips to the trainee", () => {
    for (const c of Object.values(DEFAULT_TRAINING)) {
      const sent = JSON.stringify(forTrainee(c));
      expect(sent).not.toContain('"right"');
      expect(sent).not.toContain("lookFor");
    }
  });
  it("starts with training that makes sense", () => {
    for (const c of Object.values(DEFAULT_TRAINING)) {
      expect(c.questions.every((q) => q.options[q.right])).toBe(true);
      for (const part of [c.docs, c.questions, c.tickets])
        expect(new Set(part.map((x) => x.id)).size).toBe(part.length);
    }
  });
  it("scores the exam", () => {
    expect(gradeExam(t.questions, right)?.score).toBe(100);
    const first = t.questions[0]!;
    const oneWrong = { ...right, [first.id]: first.right ? 0 : 1 };
    expect(gradeExam(t.questions, oneWrong)?.score).toBe(90);
  });
  it("refuses missing and impossible answers", () => {
    expect(gradeExam(t.questions, {})).toBeNull();
    expect(gradeExam(t.questions, { ...right, [t.questions[0]!.id]: 5 })).toBeNull();
  });
  it("counts the exam and the tickets for half each", () => {
    expect(suggestedScore(80, [10, 6])).toBe(80);
    expect(suggestedScore(100, [0])).toBe(50);
    expect(suggestedScore(70, [])).toBe(70);
  });
  it("goes one step at a time", () => {
    const i = { status: "training" as const, docs_read: ["doc1"], exam_at: null };
    const all = t.docs.map((d) => d.id);
    expect(stageOf(i, t.docs)).toBe("docs");
    expect(stageOf({ ...i, docs_read: all }, t.docs)).toBe("exam");
    // A guide added later doesn't send someone back.
    expect(stageOf({ ...i, exam_at: "x" }, t.docs)).toBe("tickets");
    expect(stageOf({ ...i, status: "failed" }, t.docs)).toBe("result");
  });
  it("gives and takes the right Discord roles", () => {
    expect(rolesFor("training", "moderator")).toEqual({
      give: ["In Training", "Trial Moderator"],
      take: [],
    });
    expect(rolesFor("passed", "staff")).toEqual({
      give: ["Trial Staff Member"],
      take: ["In Training"],
    });
    expect(rolesFor("failed", "staff").give).toEqual([]);
    expect(rolesFor("stopped", "moderator").take).toContain("Trial Moderator");
  });
});
