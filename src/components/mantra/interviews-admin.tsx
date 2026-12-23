import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowLeft, ArrowUp, ChevronRight, GraduationCap, Plus, X } from "lucide-react";
import { toast } from "sonner";
import {
  adminAddInterview,
  adminChangeInterview,
  adminDecideInterview,
  adminInterviews,
  adminSaveTraining,
  type Interview,
} from "@/lib/mantra/interviews.functions";
import {
  DEPARTMENTS,
  stageOf,
  suggestedScore,
  TICKET_ENDINGS,
  type Department,
  type TrainingContent,
} from "@/lib/mantra/interviews";
import { setSiteRank } from "@/lib/mantra/ranks.functions";
import { AccountPicker, type Account } from "./admin-site";
import { Checkbox, confirmed, SaveBar } from "./blocks";
import { Bubble } from "./interview-steps";
import { Chips } from "./mod-kit";
import { useSiteRanks } from "./team-ranks";
import { Avatar, Empty, ErrorNote, Field, Modal, Spinner, timeAgo } from "./ui";

type View = "people" | Department;
type Training = Record<Department, TrainingContent>;

/** Admin portal: who is in training, their answers, and the training itself. */
export function InterviewsTab() {
  const load = useServerFn(adminInterviews);
  const q = useQuery({
    queryKey: ["admin-interviews"],
    queryFn: () => load(),
    refetchInterval: 15000,
  });
  const [view, setView] = useState<View>("people");
  const [openId, setOpenId] = useState<string | null>(null);
  if (q.error) return <ErrorNote error={q.error} />;
  if (!q.data) return <Spinner />;
  const { interviews, training } = q.data;
  const open = interviews.find((i) => i.id === openId);
  if (open)
    return (
      <OneInterview
        key={`${open.id}-${open.status}`}
        i={open}
        training={training[open.department]}
        onBack={() => setOpenId(null)}
      />
    );
  return (
    <div className="portal-stack">
      <div className="mp-page admin-switch">
        <Chips
          value={view}
          onChange={setView}
          options={[
            { key: "people", label: "People" },
            { key: "staff", label: "Staff training" },
            { key: "moderator", label: "Moderation training" },
          ]}
        />
      </div>
      {view === "people" ? (
        <People interviews={interviews} training={training} onOpen={setOpenId} />
      ) : (
        <TrainingEditor key={view} department={view} saved={training[view]} />
      )}
    </div>
  );
}

function useAgain() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ["admin-interviews"] });
}

// ----------------------------------------------------------------------------- people
const GROUPS: { label: string; has: Interview["status"][] }[] = [
  { label: "Ready to mark", has: ["waiting"] },
  { label: "In training", has: ["training"] },
  { label: "Finished", has: ["passed", "failed", "stopped"] },
];

function where(i: Interview, t: TrainingContent) {
  const stage = stageOf(i, t.docs);
  if (stage === "docs")
    return `Reading, ${t.docs.filter((d) => i.docs_read.includes(d.id)).length} of ${t.docs.length} guides`;
  if (stage === "exam") return "Ready for the exam";
  if (stage === "tickets") return "Answering the example tickets";
  if (stage === "waiting") return `Handed in ${i.tickets_at ? timeAgo(i.tickets_at) : ""}`;
  return i.status === "stopped"
    ? "Stopped"
    : `${i.status === "passed" ? "Passed" : "Didn't pass"} with ${i.score}%`;
}

function People({
  interviews,
  training,
  onOpen,
}: {
  interviews: Interview[];
  training: Training;
  onOpen: (id: string) => void;
}) {
  const addFn = useServerFn(adminAddInterview);
  const again = useAgain();
  const [picking, setPicking] = useState(false);
  const [who, setWho] = useState<Account | null>(null);
  const name = who?.display_name ?? "this person";
  const add = useMutation({
    mutationFn: (department: Department) => addFn({ data: { userId: who!.id, department } }),
    onSuccess: () => {
      toast.success(`${name} is in training. The bot gives them the role now.`);
      setWho(null);
      void again();
    },
    onError: (e) => toast.error(e.message),
  });
  const running = interviews.filter((i) => i.status === "training" || i.status === "waiting");
  return (
    <>
      <div className="section-row">
        <p className="muted">
          People in training get the In Training role and their trial role in Discord.
        </p>
        <button className="btn btn-light btn-sm" onClick={() => setPicking(true)}>
          <Plus size={14} /> Add a person
        </button>
      </div>
      {!interviews.length ? (
        <Empty
          icon={<GraduationCap size={22} />}
          title="Nobody in training yet"
          text="Add someone and pick their department. They get a message right away."
        />
      ) : (
        GROUPS.map((g) => {
          const list = interviews.filter((i) => g.has.includes(i.status));
          return (
            !!list.length && (
              <section key={g.label} className="iv-list">
                <h2>{g.label}</h2>
                {list.map((i) => (
                  <button key={i.id} type="button" onClick={() => onOpen(i.id)}>
                    <Avatar name={i.name} src={i.avatar_url} size={38} />
                    <span className="list-grow">
                      <strong>{i.name}</strong>
                      <small>
                        {DEPARTMENTS[i.department].role}. {where(i, training[i.department])}
                      </small>
                      {i.role_state === "failed" && <small className="bad">{i.role_message}</small>}
                    </span>
                    <ChevronRight size={17} aria-hidden="true" />
                  </button>
                ))}
              </section>
            )
          );
        })
      )}
      <Modal
        open={picking}
        onClose={() => setPicking(false)}
        title="Who joins the team?"
        description="Pick someone who has signed in to Mantra with Discord and Roblox."
      >
        <AccountPicker
          exclude={new Set(running.map((i) => i.user_id))}
          onPick={(a) => {
            setPicking(false);
            setWho(a);
          }}
        />
      </Modal>
      <Modal
        open={!!who}
        onClose={() => setWho(null)}
        title={`Which department is ${name} going to?`}
        description="The bot gives them the role and sends them a message."
      >
        <div className="iv-pick">
          {(Object.keys(DEPARTMENTS) as Department[]).map((d) => (
            <button key={d} type="button" disabled={add.isPending} onClick={() => add.mutate(d)}>
              <strong>{DEPARTMENTS[d].label}</strong>
              <small>{DEPARTMENTS[d].role}</small>
            </button>
          ))}
        </div>
      </Modal>
    </>
  );
}

// ------------------------------------------------------------------------ one interview
function OneInterview({
  i,
  training,
  onBack,
}: {
  i: Interview;
  training: TrainingContent;
  onBack: () => void;
}) {
  const decideFn = useServerFn(adminDecideInterview);
  const changeFn = useServerFn(adminChangeInterview);
  const rankFn = useServerFn(setSiteRank);
  const again = useAgain();
  const { myId } = useSiteRanks();
  const dep = DEPARTMENTS[i.department];
  const [marks, setMarks] = useState<(number | null)[]>(
    () => i.tickets?.map((t) => t.mark ?? null) ?? [],
  );
  const [own, setOwn] = useState<string | null>(null);
  const [feedback, setFeedback] = useState(i.feedback ?? "");
  const [rank, setRank] = useState(true);
  const given = marks.filter((m): m is number => m !== null);
  const marked = given.length === marks.length;
  const score =
    own !== null
      ? Math.min(100, Math.max(0, Math.round(Number(own) || 0)))
      : marked
        ? suggestedScore(i.exam_score ?? 0, given)
        : null;
  const enough = score !== null && score >= training.passScore;
  const canRank = i.user_id !== myId;

  const decide = useMutation({
    mutationFn: async (passed: boolean) => {
      await decideFn({
        data: { interviewId: i.id, passed, score: score!, marks: given, feedback },
      });
      if (!passed || !rank || !canRank) return null;
      // The result is already sent, so a problem here only needs a separate word.
      return rankFn({ data: { userId: i.user_id, rank: dep.rank, on: true } }).then(
        () => null,
        (e: Error) => e.message,
      );
    },
    onSuccess: (problem) => {
      toast.success(`${i.name} has the result.`);
      if (problem) toast.error(`They didn't get ${dep.rankLabel} on Mantra: ${problem}`);
      void again();
    },
    onError: (e) => toast.error(e.message),
  });
  const change = useMutation({
    mutationFn: (what: "again" | "stop" | "roles") =>
      changeFn({ data: { interviewId: i.id, do: what } }),
    onSuccess: () => void again(),
    onError: (e) => toast.error(e.message),
  });
  const send = async (passed: boolean) => {
    const odd = passed !== enough;
    const ok = await confirmed(
      passed ? `Pass ${i.name} with ${score}%?` : `Tell ${i.name} they didn't pass?`,
      {
        body: odd
          ? `${score}% is ${enough ? "enough" : "not enough"} to pass (it takes ${training.passScore}%), but you decide. They get a message right away.`
          : passed
            ? "They get their score and your feedback, and In Training is taken away in Discord."
            : "They get their score and your feedback, and lose the training roles in Discord.",
        confirmLabel: passed ? "They passed" : "Send it",
        danger: !passed,
      },
    );
    if (ok) decide.mutate(passed);
  };
  const running = i.status === "training" || i.status === "waiting";
  return (
    <div className="portal-stack iv-one">
      <button className="text-link back-link" onClick={onBack}>
        <ArrowLeft size={14} /> All interviews
      </button>
      <section className="card iv-who">
        <Avatar name={i.name} src={i.avatar_url} size={52} />
        <div className="list-grow">
          <h2>{i.name}</h2>
          <p className="muted">
            {dep.role}. {where(i, training)}.{i.attempt > 1 && ` Try number ${i.attempt}.`}
            {i.added_by_name && ` Added by ${i.added_by_name} ${timeAgo(i.created_at)}.`}
          </p>
          <p className={i.role_state === "failed" ? "bad" : "muted"}>
            {i.role_state === "pending" || i.role_state === "running"
              ? "The bot is changing their Discord roles."
              : i.role_message}
          </p>
        </div>
        <div className="row-actions">
          {i.role_state === "failed" && (
            <button
              className="btn btn-outline btn-sm"
              disabled={change.isPending}
              onClick={() => change.mutate("roles")}
            >
              Try the roles again
            </button>
          )}
          {i.status === "failed" && (
            <button
              className="btn btn-light btn-sm"
              disabled={change.isPending}
              onClick={() => change.mutate("again")}
            >
              Let them try again
            </button>
          )}
          {running && (
            <button
              className="btn btn-ghost btn-sm bad"
              disabled={change.isPending}
              onClick={() =>
                void confirmed(`Stop ${i.name}'s training?`, {
                  body: "They lose the training roles in Discord. You can add them again later.",
                  confirmLabel: "Stop training",
                  danger: true,
                }).then((ok) => ok && change.mutate("stop"))
              }
            >
              Stop training
            </button>
          )}
        </div>
      </section>

      {i.exam ? (
        <section className="card iv-sheet">
          <div className="section-row">
            <h2>Exam</h2>
            <strong>{i.exam_score}%</strong>
          </div>
          <ol>
            {i.exam.map((x, n) => (
              <li key={n}>
                <strong>{x.text}</strong>
                <span className={x.picked === x.right ? "good" : "bad"}>
                  {x.picked === x.right ? "Right: " : "Wrong: "}
                  {x.options[x.picked]}
                </span>
                {x.picked !== x.right && <span>Should be: {x.options[x.right]}</span>}
              </li>
            ))}
          </ol>
        </section>
      ) : (
        <p className="muted">Their answers show up here once they take the exam.</p>
      )}

      {i.tickets?.map((t, n) => (
        <section key={t.id} className="card iv-marked ticket-view">
          <h2>{t.subject}</h2>
          <div className="chat">
            <Bubble who={t.from}>{t.message}</Bubble>
            <Bubble who={i.name} own>
              {t.reply}
            </Bubble>
            {t.followUp && <Bubble who={t.from}>{t.followUp}</Bubble>}
            {t.followReply && (
              <Bubble who={i.name} own>
                {t.followReply}
              </Bubble>
            )}
          </div>
          <p>
            <strong>Then:</strong> {TICKET_ENDINGS[t.ending]}
          </p>
          {t.lookFor && (
            <p className="muted">
              <strong>A good answer:</strong> {t.lookFor}
            </p>
          )}
          {i.status === "waiting" ? (
            <div className="iv-marks" role="radiogroup" aria-label={`Mark for ${t.subject}`}>
              {Array.from({ length: 11 }, (_, m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={marks[n] === m}
                  className={marks[n] === m ? "is-picked" : ""}
                  onClick={() => setMarks((all) => all.map((x, k) => (k === n ? m : x)))}
                >
                  {m}
                </button>
              ))}
            </div>
          ) : (
            t.mark !== undefined && <strong>{t.mark} out of 10</strong>
          )}
        </section>
      ))}

      {i.status === "waiting" && (
        <section className="card form iv-decide">
          <h2>Result</h2>
          <Field
            label="Score out of 100"
            hint={`${
              marked
                ? "Worked out from the exam and your marks. You can change it."
                : "Give every ticket a mark first."
            } It takes ${training.passScore}% to pass.`}
          >
            <input
              type="number"
              min={0}
              max={100}
              value={own ?? score ?? ""}
              onChange={(e) => setOwn(e.target.value === "" ? null : e.target.value)}
            />
          </Field>
          <Field label="What do you want to tell them? (optional)">
            <textarea
              rows={3}
              maxLength={1000}
              value={feedback}
              placeholder="What went well, and what they can do better"
              onChange={(e) => setFeedback(e.target.value)}
            />
          </Field>
          {canRank && (
            <Checkbox
              checked={rank}
              onChange={setRank}
              label={`If they pass, make them ${dep.rankLabel} on Mantra`}
              hint="They can open their portal right away."
            />
          )}
          <div className="form-actions">
            <button
              className={`btn ${enough || score === null ? "btn-ghost" : "btn-light"}`}
              disabled={!marked || score === null || decide.isPending}
              onClick={() => void send(false)}
            >
              They didn't pass
            </button>
            <button
              className={`btn ${enough ? "btn-light" : "btn-outline"}`}
              disabled={!marked || score === null || decide.isPending}
              onClick={() => void send(true)}
            >
              They passed
            </button>
          </div>
        </section>
      )}
      {i.decided_at && (
        <section className="card iv-sheet">
          <h2>
            {i.status === "passed" ? "Passed" : "Didn't pass"} with {i.score}%
          </h2>
          <p className="muted">
            Sent by {i.decided_by_name} {timeAgo(i.decided_at)}
          </p>
          {i.feedback && <p>{i.feedback}</p>}
        </section>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ editing the training
const newId = () => crypto.randomUUID();
type Part = "docs" | "questions" | "tickets";

function TrainingEditor({ department, saved }: { department: Department; saved: TrainingContent }) {
  const saveFn = useServerFn(adminSaveTraining);
  const again = useAgain();
  // The list refreshes by itself; edits stay until they are saved or reset.
  const [edit, setEdit] = useState<TrainingContent | null>(null);
  const [part, setPart] = useState<Part>("docs");
  const c = edit ?? saved;
  const save = useMutation({
    mutationFn: () => saveFn({ data: { department, content: c } }),
    onSuccess: async () => {
      toast.success("Saved. New answers use this version.");
      await again();
      setEdit(null);
    },
    onError: (e) => toast.error(e.message),
  });
  type Item<P extends Part> = TrainingContent[P][number];
  const rows = <P extends Part>(key: P, list: Item<P>[]) => setEdit({ ...c, [key]: list });
  const tools = <P extends Part>(key: P, n: number, label: string): ReactNode => {
    const list = c[key] as Item<P>[];
    const swap = (a: number, b: number) => {
      const next = [...list];
      [next[a], next[b]] = [next[b]!, next[a]!];
      rows(key, next);
    };
    return (
      <div className="iv-tools">
        <strong>{label}</strong>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Move ${label} up`}
          disabled={!n}
          onClick={() => swap(n, n - 1)}
        >
          <ArrowUp size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Move ${label} down`}
          disabled={n === list.length - 1}
          onClick={() => swap(n, n + 1)}
        >
          <ArrowDown size={15} />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label={`Delete ${label}`}
          onClick={() =>
            rows(
              key,
              list.filter((_, k) => k !== n),
            )
          }
        >
          <X size={15} />
        </button>
      </div>
    );
  };
  const put = <P extends Part>(key: P, n: number, v: Partial<Item<P>>) =>
    rows(
      key,
      (c[key] as Item<P>[]).map((x, k) => (k === n ? { ...x, ...v } : x)),
    );
  return (
    <div className="iv-editor">
      <section className="card form">
        <Field
          label="Score needed to pass"
          hint="Out of 100. Half comes from the exam, half from the example tickets."
        >
          <input
            type="number"
            min={1}
            max={100}
            value={c.passScore || ""}
            onChange={(e) => setEdit({ ...c, passScore: Math.round(Number(e.target.value)) })}
          />
        </Field>
      </section>
      <div className="mp-page admin-switch">
        <Chips
          value={part}
          onChange={setPart}
          options={[
            { key: "docs", label: "Guides", count: c.docs.length },
            { key: "questions", label: "Exam", count: c.questions.length },
            { key: "tickets", label: "Example tickets", count: c.tickets.length },
          ]}
        />
      </div>

      {part === "docs" &&
        c.docs.map((d, n) => (
          <section key={d.id} className="card form">
            {tools("docs", n, `Guide ${n + 1}`)}
            <Field label="Title">
              <input
                maxLength={80}
                value={d.title}
                onChange={(e) => put("docs", n, { title: e.target.value })}
              />
            </Field>
            <Field label="Text" hint="Start a line with # for a heading, or with - for a list.">
              <textarea
                rows={10}
                maxLength={8000}
                value={d.body}
                onChange={(e) => put("docs", n, { body: e.target.value })}
              />
            </Field>
          </section>
        ))}

      {part === "questions" &&
        c.questions.map((x, n) => (
          <section key={x.id} className="card form">
            {tools("questions", n, `Question ${n + 1}`)}
            <Field label="Question">
              <input
                maxLength={300}
                value={x.text}
                onChange={(e) => put("questions", n, { text: e.target.value })}
              />
            </Field>
            <Field block label="Answers" hint="Tick the right one.">
              <div className="iv-answers">
                {x.options.map((o, k) => (
                  <div key={k}>
                    <input
                      type="radio"
                      name={x.id}
                      checked={x.right === k}
                      aria-label={`Answer ${k + 1} is right`}
                      onChange={() => put("questions", n, { right: k })}
                    />
                    <input
                      maxLength={200}
                      value={o}
                      aria-label={`Answer ${k + 1}`}
                      onChange={(e) =>
                        put("questions", n, {
                          options: x.options.map((y, j) => (j === k ? e.target.value : y)),
                        })
                      }
                    />
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Delete answer ${k + 1}`}
                      disabled={x.options.length <= 2 || x.right === k}
                      onClick={() =>
                        put("questions", n, {
                          options: x.options.filter((_, j) => j !== k),
                          right: x.right > k ? x.right - 1 : x.right,
                        })
                      }
                    >
                      <X size={15} />
                    </button>
                  </div>
                ))}
                {x.options.length < 6 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => put("questions", n, { options: [...x.options, ""] })}
                  >
                    <Plus size={14} /> Add an answer
                  </button>
                )}
              </div>
            </Field>
          </section>
        ))}

      {part === "tickets" &&
        c.tickets.map((t, n) => (
          <section key={t.id} className="card form">
            {tools("tickets", n, `Ticket ${n + 1}`)}
            <div className="form-row">
              <Field label="From">
                <input
                  maxLength={40}
                  value={t.from}
                  onChange={(e) => put("tickets", n, { from: e.target.value })}
                />
              </Field>
              <Field label="Subject">
                <input
                  maxLength={100}
                  value={t.subject}
                  onChange={(e) => put("tickets", n, { subject: e.target.value })}
                />
              </Field>
            </div>
            <Field label="What they write">
              <textarea
                rows={3}
                maxLength={2000}
                value={t.message}
                onChange={(e) => put("tickets", n, { message: e.target.value })}
              />
            </Field>
            <Field
              label="What they write back (optional)"
              hint="Shows up after the first reply, like a real chat."
            >
              <textarea
                rows={2}
                maxLength={2000}
                value={t.followUp}
                onChange={(e) => put("tickets", n, { followUp: e.target.value })}
              />
            </Field>
            <Field label="A good answer (optional)" hint="Only admins see this while marking.">
              <textarea
                rows={2}
                maxLength={1000}
                value={t.lookFor}
                onChange={(e) => put("tickets", n, { lookFor: e.target.value })}
              />
            </Field>
          </section>
        ))}

      <button
        type="button"
        className="btn btn-outline iv-add"
        onClick={() => {
          if (part === "docs") rows("docs", [...c.docs, { id: newId(), title: "", body: "" }]);
          else if (part === "questions")
            rows("questions", [
              ...c.questions,
              { id: newId(), text: "", options: ["", ""], right: 0 },
            ]);
          else
            rows("tickets", [
              ...c.tickets,
              { id: newId(), from: "", subject: "", message: "", followUp: "", lookFor: "" },
            ]);
        }}
      >
        <Plus size={15} />
        {part === "docs"
          ? "Add a guide"
          : part === "questions"
            ? "Add a question"
            : "Add an example ticket"}
      </button>
      <SaveBar
        dirty={!!edit}
        saving={save.isPending}
        onSave={() => save.mutate()}
        onDiscard={() => setEdit(null)}
      />
    </div>
  );
}
