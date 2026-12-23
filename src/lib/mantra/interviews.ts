// Interviews for the Mantra team: what a training holds, and how it is scored.
// Shared by the server, the admin portal and the interview page.

import type { SiteRank } from "./site-ranks";

export type Department = "staff" | "moderator";
export const DEPARTMENTS: Record<
  Department,
  { label: string; role: string; rank: SiteRank; rankLabel: string }
> = {
  staff: {
    label: "Staff",
    role: "Trial Staff Member",
    rank: "junior_staff",
    rankLabel: "Junior Staff",
  },
  moderator: {
    label: "Moderation",
    role: "Trial Moderator",
    rank: "junior_moderator",
    rankLabel: "Junior Moderator",
  },
};

export type TrainingDoc = { id: string; title: string; body: string };
export type ExamQuestion = { id: string; text: string; options: string[]; right: number };
export type ExampleTicket = {
  id: string;
  from: string;
  subject: string;
  message: string;
  /** What the person writes back after the first answer. Empty means nothing. */
  followUp: string;
  /** Only the person marking it sees this. */
  lookFor: string;
};
export type TrainingContent = {
  passScore: number;
  docs: TrainingDoc[];
  questions: ExamQuestion[];
  tickets: ExampleTicket[];
};

export type InterviewStatus = "training" | "waiting" | "passed" | "failed" | "stopped";
export type InterviewStage = "docs" | "exam" | "tickets" | "waiting" | "result";

/** What someone does with a ticket once they have answered it. */
export const TICKET_ENDINGS = {
  solve: "Mark it solved",
  wait: "Keep it open and wait",
  handover: "Pass it to an admin",
} as const;
export type TicketEnding = keyof typeof TICKET_ENDINGS;

export type ExamSheet = { text: string; options: string[]; right: number; picked: number }[];
export type TicketAnswer = {
  id: string;
  reply: string;
  followReply: string;
  ending: TicketEnding;
};
export type TicketSheet = (ExampleTicket & Omit<TicketAnswer, "id"> & { mark?: number })[];

/** The right answers stay on the server: this is what the trainee's browser gets. */
export type TrainingForTrainee = {
  docs: TrainingDoc[];
  questions: Omit<ExamQuestion, "right">[];
  tickets: Omit<ExampleTicket, "lookFor">[];
};
export const forTrainee = (c: TrainingContent): TrainingForTrainee => ({
  docs: c.docs,
  questions: c.questions.map(({ id, text, options }) => ({ id, text, options })),
  tickets: c.tickets.map(({ id, from, subject, message, followUp }) => ({
    id,
    from,
    subject,
    message,
    followUp,
  })),
});

export function stageOf(
  i: {
    status: InterviewStatus;
    docs_read: string[];
    exam_at: string | null;
  },
  docs: { id: string }[],
): InterviewStage {
  if (i.status === "waiting") return "waiting";
  if (i.status !== "training") return "result";
  if (i.exam_at) return "tickets";
  return docs.every((d) => i.docs_read.includes(d.id)) ? "exam" : "docs";
}

/** Null when an answer is missing, or belongs to a question that has changed since. */
export function gradeExam(questions: ExamQuestion[], answers: Record<string, number>) {
  const sheet: ExamSheet = [];
  for (const q of questions) {
    const picked = answers[q.id];
    if (picked === undefined || !q.options[picked]) return null;
    sheet.push({ text: q.text, options: q.options, right: q.right, picked });
  }
  const good = sheet.filter((s) => s.picked === s.right).length;
  return { sheet, score: sheet.length ? Math.round((good / sheet.length) * 100) : 0 };
}

/** Half exam, half tickets (each marked 0 to 10). An admin can always set something else. */
export function suggestedScore(examScore: number, marks: number[]) {
  if (!marks.length) return examScore;
  const tickets = (marks.reduce((n, m) => n + m, 0) / (marks.length * 10)) * 100;
  return Math.round((examScore + tickets) / 2);
}
