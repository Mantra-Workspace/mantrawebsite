import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, ArrowRight, Check, ChevronRight, Send } from "lucide-react";
import { toast } from "sonner";
import {
  myInterview,
  myInterviewCard,
  readTrainingDoc,
  submitExam,
  submitTickets,
} from "@/lib/mantra/interviews.functions";
import {
  DEPARTMENTS,
  TICKET_ENDINGS,
  type InterviewStage,
  type TicketAnswer,
  type TicketEnding,
  type TrainingDoc,
  type TrainingForTrainee,
} from "@/lib/mantra/interviews";
import { AgreeSheet } from "./agree-sheet";
import { useAgreementToSign } from "./agreements";
import { confirmed } from "./blocks";
import { Avatar, ErrorNote, Spinner } from "./ui";
import { useDisplayName } from "./user-menu";

/** On the dashboard, for people in training and for two weeks after their result. */
export function InterviewCard() {
  const load = useServerFn(myInterviewCard);
  const q = useQuery({ queryKey: ["my-interview-card"], queryFn: () => load(), staleTime: 60000 });
  const i = q.data;
  if (!i) return null;
  if (i.decided_at && Date.now() - Date.parse(i.decided_at) > 14 * 86400000) return null;
  const text = {
    training: "Read the guides, take the exam and answer a few example tickets.",
    waiting: "All done. An admin is reading your answers.",
    passed: "You passed! See your score.",
    failed: "Your result is in.",
    stopped: "",
  }[i.status];
  return (
    <Link to="/interview" className="card start-card review-ask">
      <span className="list-grow">
        <strong>{DEPARTMENTS[i.department].role} training</strong>
        <small>{text}</small>
      </span>
      <span className="btn btn-light btn-sm">
        {i.status === "training" ? "Open training" : "Open"}
      </span>
    </Link>
  );
}

const STEPS: { key: InterviewStage; label: string }[] = [
  { key: "docs", label: "Read" },
  { key: "exam", label: "Exam" },
  { key: "tickets", label: "Example tickets" },
  { key: "waiting", label: "Result" },
];

/** The whole training of the signed-in person, one step at a time. */
export function InterviewSteps() {
  const load = useServerFn(myInterview);
  const client = useQueryClient();
  const toSign = useAgreementToSign();
  const q = useQuery({
    queryKey: ["my-interview"],
    queryFn: () => load(),
    // The result can arrive while the page is open.
    refetchInterval: (query) => (query.state.data?.stage === "waiting" ? 20000 : false),
  });
  const next = async () => {
    await client.invalidateQueries({ queryKey: ["my-interview"] });
    void client.invalidateQueries({ queryKey: ["my-interview-card"] });
    window.scrollTo({ top: 0 });
  };
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  const i = q.data;
  if (!i)
    return (
      <div className="empty">
        <h3>You're not in training</h3>
        <p>When an admin adds you to a department, your training shows up here.</p>
        <Link to="/dashboard" className="btn btn-light btn-sm">
          Back to workspaces
        </Link>
      </div>
    );
  const { role } = DEPARTMENTS[i.department];
  const steps = STEPS.filter((s) => s.key !== "tickets" || i.training.tickets.length);
  const at =
    i.stage === "result"
      ? steps.length
      : Math.max(
          0,
          steps.findIndex((s) => s.key === i.stage),
        );
  const draft = `mantra-interview-${i.id}-${i.attempt}`;
  return (
    <>
      <header className="iv-head">
        <span className="eyebrow">Mantra training</span>
        <h1>{role}</h1>
        <ol className="iv-steps">
          {steps.map((s, n) => (
            <li
              key={s.key}
              className={n < at ? "is-done" : n === at ? "is-now" : ""}
              aria-current={n === at ? "step" : undefined}
            >
              <b>{n < at ? <Check size={14} strokeWidth={3} /> : n + 1}</b>
              {s.label}
            </li>
          ))}
        </ol>
      </header>
      {i.stage === "docs" && <Docs docs={i.training.docs} read={i.docs_read} onRead={next} />}
      {i.stage === "exam" && (
        <Exam
          draft={`${draft}-exam`}
          docs={i.training.docs}
          questions={i.training.questions}
          passScore={i.pass_score}
          onDone={next}
        />
      )}
      {i.stage === "tickets" && (
        <Tickets draft={`${draft}-tickets`} tickets={i.training.tickets} onDone={next} />
      )}
      {i.stage === "waiting" && (
        <section className="card iv-end">
          <h2>You're done</h2>
          <p>
            An admin reads your answers now. You'll get your result here, in your Mantra inbox and
            as a message from the bot.
          </p>
        </section>
      )}
      {i.stage === "result" && i.result && (
        <section className="card iv-end">
          <h2>{i.status === "passed" ? "You passed!" : "You didn't pass this time"}</h2>
          <strong className="iv-score">{i.result.score}%</strong>
          <p>
            {i.status === "passed"
              ? toSign.data
                ? `You're now a ${role}. Sign your team agreement and you can start.`
                : `You're now a ${role}. Welcome to the team.`
              : `You need ${i.pass_score}% to pass. An admin can let you try again.`}
          </p>
          {i.status === "passed" && toSign.data && (
            <Link to="/agreement" className="btn btn-light">
              Read and sign
            </Link>
          )}
          {i.result.feedback && (
            <blockquote>
              {i.result.feedback}
              {i.result.by && <cite>{i.result.by}</cite>}
            </blockquote>
          )}
        </section>
      )}
    </>
  );
}

function Docs({
  docs,
  read,
  onRead,
}: {
  docs: TrainingDoc[];
  read: string[];
  onRead: () => Promise<void>;
}) {
  const save = useServerFn(readTrainingDoc);
  const [open, setOpen] = useState<TrainingDoc | null>(null);
  return (
    <section className="card iv-docs">
      <h2>Read these first</h2>
      <p className="muted">The exam is about what's in here. You can come back to them any time.</p>
      <DocRows docs={docs} read={read} onOpen={setOpen} />
      {open && (
        <AgreeSheet
          key={open.id}
          from="Mantra"
          title={open.title}
          text={open.body}
          agreeLabel="I've read this"
          onAgree={() => save({ data: { docId: open.id } })}
          onDone={() => {
            setOpen(null);
            void onRead();
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

function DocRows({
  docs,
  read,
  onOpen,
}: {
  docs: TrainingDoc[];
  read: string[];
  onOpen: (d: TrainingDoc) => void;
}) {
  return (
    <div className="iv-rows">
      {docs.map((d, n) => (
        <button key={d.id} type="button" onClick={() => onOpen(d)}>
          <b>{n + 1}</b>
          <strong>{d.title}</strong>
          <small>{read.includes(d.id) ? "Read" : "Not read yet"}</small>
          <ChevronRight size={17} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

/** Keeps half-finished answers in this browser, so a refresh doesn't lose them. */
function useDraft<T>(name: string, empty: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      return { ...empty, ...(JSON.parse(localStorage.getItem(name) ?? "{}") as T) };
    } catch {
      return empty;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(name, JSON.stringify(value));
    } catch {
      /* private windows can refuse this */
    }
  }, [name, value]);
  const clear = () => {
    try {
      localStorage.removeItem(name);
    } catch {
      /* nothing to clear */
    }
  };
  return [value, setValue, clear] as const;
}

function Exam({
  draft,
  docs,
  questions,
  passScore,
  onDone,
}: {
  draft: string;
  docs: TrainingDoc[];
  questions: TrainingForTrainee["questions"];
  passScore: number;
  onDone: () => Promise<void>;
}) {
  const send = useServerFn(submitExam);
  const [answers, setAnswers, clear] = useDraft<Record<string, number>>(draft, {});
  const [n, setN] = useState(-1);
  const [open, setOpen] = useState<TrainingDoc | null>(null);
  const hand = useMutation({
    mutationFn: () =>
      send({
        data: {
          answers: Object.fromEntries(
            questions.filter((q) => q.id in answers).map((q) => [q.id, answers[q.id]!]),
          ),
        },
      }),
    onSuccess: async () => {
      clear();
      await onDone();
    },
    onError: (e) => toast.error(e.message),
  });
  if (n < 0)
    return (
      <section className="card iv-docs">
        <h2>The exam</h2>
        <p className="muted">
          {questions.length} questions, one right answer each. You can go back and change an answer
          until you hand it in. After that it's final. You need {passScore}% in total to pass.
        </p>
        <div className="iv-foot">
          <button className="btn btn-light" onClick={() => setN(0)}>
            {Object.keys(answers).length ? "Continue" : "Start the exam"}
          </button>
        </div>
        <h3>Read something again</h3>
        <DocRows docs={docs} read={docs.map((d) => d.id)} onOpen={setOpen} />
        {open && (
          <AgreeSheet
            key={open.id}
            from="Mantra"
            title={open.title}
            text={open.body}
            onAgree={() => Promise.resolve({ at: "" })}
            readOnly
            onClose={() => setOpen(null)}
          />
        )}
      </section>
    );
  const q = questions[Math.min(n, questions.length - 1)]!;
  const last = n >= questions.length - 1;
  const missing = questions.filter((x) => answers[x.id] === undefined).length;
  return (
    <section className="card iv-question" key={q.id}>
      <small className="muted">
        Question {n + 1} of {questions.length}
      </small>
      <h2 id="iv-q">{q.text}</h2>
      <div className="iv-options" role="radiogroup" aria-labelledby="iv-q">
        {q.options.map((o, k) => (
          <label key={k} className={answers[q.id] === k ? "is-picked" : ""}>
            <input
              type="radio"
              name={q.id}
              checked={answers[q.id] === k}
              onChange={() => setAnswers((a) => ({ ...a, [q.id]: k }))}
            />
            {o}
          </label>
        ))}
      </div>
      <div className="iv-foot">
        <button className="btn btn-ghost" onClick={() => setN(n - 1)}>
          <ArrowLeft size={15} /> Back
        </button>
        {last ? (
          <button
            className="btn btn-light"
            disabled={!!missing || hand.isPending}
            onClick={() =>
              void confirmed("Hand in your exam?", {
                body: "You can't change your answers after this.",
                confirmLabel: "Hand it in",
              }).then((ok) => ok && hand.mutate())
            }
          >
            {missing ? `${missing} still to answer` : "Hand in"}
          </button>
        ) : (
          <button
            className="btn btn-light"
            disabled={answers[q.id] === undefined}
            onClick={() => setN(n + 1)}
          >
            Next <ArrowRight size={15} />
          </button>
        )}
      </div>
    </section>
  );
}

const ENDINGS = Object.keys(TICKET_ENDINGS) as TicketEnding[];
type TicketDraft = Partial<Omit<TicketAnswer, "id">>;

function Tickets({
  draft,
  tickets,
  onDone,
}: {
  draft: string;
  tickets: TrainingForTrainee["tickets"];
  onDone: () => Promise<void>;
}) {
  const send = useServerFn(submitTickets);
  const { name } = useDisplayName();
  const [all, setAll, clear] = useDraft<Record<string, TicketDraft>>(draft, {});
  const [n, setN] = useState(0);
  const [text, setText] = useState("");
  const hand = useMutation({
    mutationFn: () =>
      send({
        data: {
          answers: tickets.map((t) => ({
            id: t.id,
            reply: all[t.id]?.reply ?? "",
            followReply: all[t.id]?.followReply ?? "",
            ending: all[t.id]?.ending ?? "wait",
          })),
        },
      }),
    onSuccess: async () => {
      clear();
      await onDone();
    },
    onError: (e) => toast.error(e.message),
  });
  const t = tickets[Math.min(n, tickets.length - 1)]!;
  const mine = all[t.id] ?? {};
  const set = (v: TicketDraft) => setAll((a) => ({ ...a, [t.id]: { ...a[t.id], ...v } }));
  const answered = !!mine.reply && (!t.followUp || !!mine.followReply);
  const last = n >= tickets.length - 1;
  const ready = tickets.every((x) => {
    const a = all[x.id];
    return a?.reply && a.ending && (!x.followUp || a.followReply);
  });
  const reply = () => {
    if (!text.trim()) return;
    set(mine.reply ? { followReply: text.trim() } : { reply: text.trim() });
    setText("");
  };
  const move = (to: number) => {
    setText("");
    setN(to);
    window.scrollTo({ top: 0 });
  };
  return (
    <div className="ticket-view iv-ticket" key={t.id}>
      <p className="muted">
        These people aren't real. Answer them the way you would answer a real ticket.
      </p>
      <div className="ticket-head">
        <div>
          <span className="eyebrow">
            Example ticket {n + 1} of {tickets.length}
          </span>
          <h1>{t.subject}</h1>
        </div>
      </div>
      <div className="card chat">
        <Bubble who={t.from}>{t.message}</Bubble>
        {mine.reply && (
          <Bubble who={name} own>
            {mine.reply}
          </Bubble>
        )}
        {mine.reply && t.followUp && <Bubble who={t.from}>{t.followUp}</Bubble>}
        {mine.followReply && (
          <Bubble who={name} own>
            {mine.followReply}
          </Bubble>
        )}
      </div>
      {!answered ? (
        <form
          className="card composer"
          onSubmit={(e) => {
            e.preventDefault();
            reply();
          }}
        >
          <textarea
            value={text}
            rows={4}
            maxLength={3000}
            aria-label="Your reply"
            placeholder={`Reply to ${t.from}…`}
            onChange={(e) => setText(e.target.value)}
          />
          <div className="composer-actions">
            <button className="btn btn-light btn-sm" disabled={!text.trim()}>
              <Send size={14} /> Send
            </button>
          </div>
        </form>
      ) : (
        <section className="card iv-question">
          <h2 id="iv-end">What do you do with this ticket now?</h2>
          <div className="iv-options" role="radiogroup" aria-labelledby="iv-end">
            {ENDINGS.map((k) => (
              <label key={k} className={mine.ending === k ? "is-picked" : ""}>
                <input
                  type="radio"
                  name={t.id}
                  checked={mine.ending === k}
                  onChange={() => set({ ending: k })}
                />
                {TICKET_ENDINGS[k]}
              </label>
            ))}
          </div>
          <button
            type="button"
            className="text-link"
            onClick={() =>
              setAll((a) => {
                const rest = { ...a };
                delete rest[t.id];
                return rest;
              })
            }
          >
            Answer this ticket again
          </button>
        </section>
      )}
      <div className="iv-foot">
        <button className="btn btn-ghost" disabled={!n} onClick={() => move(n - 1)}>
          <ArrowLeft size={15} /> Back
        </button>
        {last ? (
          <button
            className="btn btn-light"
            disabled={!ready || hand.isPending}
            onClick={() =>
              void confirmed("Hand in your training?", {
                body: "An admin reads your answers next. You can't change them after this.",
                confirmLabel: "Hand it in",
              }).then((ok) => ok && hand.mutate())
            }
          >
            Hand in
          </button>
        ) : (
          <button
            className="btn btn-light"
            disabled={!answered || !mine.ending}
            onClick={() => move(n + 1)}
          >
            Next ticket <ArrowRight size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

/** One message in an example ticket, drawn like a real one. */
export function Bubble({
  who,
  own = false,
  children,
}: {
  who: string;
  own?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={`msg ${own ? "is-staff is-own" : ""}`}>
      <Avatar name={who} src={null} size={34} />
      <div>
        <div className="msg-head">
          <strong>{who}</strong>
        </div>
        <p>{children}</p>
      </div>
    </div>
  );
}
