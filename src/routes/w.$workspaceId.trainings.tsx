import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Copy, GraduationCap, Pencil, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";
import {
  Avatar,
  Empty,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Spinner,
  Toggle,
} from "@/components/mantra/ui";
import { Checkbox, confirmed } from "@/components/mantra/blocks";
import { Select } from "@/components/mantra/controls";
import { useWorkspace } from "@/lib/mantra/hooks";
import {
  attendanceReport,
  deleteTraining,
  markTraining,
  saveTraining,
  trainingBoard,
  type Training,
  type TrainingPerson,
} from "@/lib/mantra/training.functions";
import attendanceScript from "../../roblox/MantraAttendance.server.lua?raw";

export const Route = createFileRoute("/w/$workspaceId/trainings")({
  head: () => ({ meta: [{ title: "Mantra Trainings" }, { name: "robots", content: "noindex" }] }),
  component: TrainingsPage,
});

type Tab = "mine" | "team" | "attendance" | "game";
type Mark = "passed" | "failed" | null;

function TrainingsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const client = useQueryClient();
  const load = useServerFn(trainingBoard);
  const markFn = useServerFn(markTraining);
  const key = ["trainings", workspaceId];
  const q = useQuery({ queryKey: key, queryFn: () => load({ data: { id: workspaceId } }) });
  const [picked, setTab] = useState<Tab | null>(null);
  const [form, setForm] = useState<Partial<Training> | null>(null);
  const [person, setPerson] = useState<TrainingPerson | null>(null);
  const [group, setGroup] = useState(false);
  const [find, setFind] = useState("");
  const mark = useMutation({
    mutationFn: (v: { trainingId: string; people: string[]; status: Mark }) =>
      markFn({ data: { id: workspaceId, ...v } }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  const { trainings, people, canMark, seesAll } = q.data;
  const me = people.find((p) => p.me);
  const tab = picked ?? (seesAll ? "team" : "mine");
  const setsUp = !!ws?.my_perms.sessions;
  const required = trainings.filter((t) => t.required);
  const shown = people.filter((p) => p.name.toLowerCase().includes(find.trim().toLowerCase()));

  return (
    <div className="page">
      <PageHeader
        title="Trainings & attendance"
        text="What everyone on the team has passed, what's missing, and who shows up to sessions."
        actions={
          canMark && (
            <div className="row-actions">
              {trainings.length > 0 && (
                <button className="btn btn-outline" onClick={() => setGroup(true)}>
                  Mark a group
                </button>
              )}
              <button className="btn btn-light" onClick={() => setForm({ required: true })}>
                <Plus size={16} /> New training
              </button>
            </div>
          )
        }
      />
      <div className="segmented" role="tablist">
        {(
          [
            ...(seesAll ? [["team", "Everyone"] as const] : []),
            ["mine", "My record"] as const,
            ["attendance", "Attendance"] as const,
            ...(setsUp ? [["game", "In your game"] as const] : []),
          ] as const
        ).map(([t, label]) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? "is-active" : ""}
            onClick={() => setTab(t)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "attendance" ? (
        <Attendance workspaceId={workspaceId} />
      ) : tab === "game" ? (
        <GameSetup workspaceId={workspaceId} hasKey={!!ws?.game_key_hash} />
      ) : !trainings.length ? (
        <Empty
          icon={<GraduationCap size={22} />}
          title="No trainings yet"
          text={
            canMark
              ? "Add the trainings your staff have to pass, like Basic Training or Moderation Training."
              : "When a host adds trainings, you'll see what you've passed here."
          }
          action={
            canMark ? (
              <button className="btn btn-light btn-sm" onClick={() => setForm({ required: true })}>
                <Plus size={14} /> Add the first one
              </button>
            ) : undefined
          }
        />
      ) : tab === "mine" ? (
        <section className="card section-card">
          {trainings.map((t) => {
            const r = me?.results[t.id];
            return (
              <div className="list-row" key={t.id}>
                <div className="list-grow">
                  <strong>{t.name}</strong>
                  <small>
                    {r
                      ? `${r.by ?? "A host"} marked it on ${new Date(r.at).toLocaleDateString()}`
                      : (t.description ?? "")}
                  </small>
                </div>
                <State status={r?.status ?? null} required={t.required} />
              </div>
            );
          })}
        </section>
      ) : (
        <>
          <section className="card section-card">
            {trainings.map((t) => {
              const passed = people.filter((p) => p.results[t.id]?.status === "passed").length;
              return (
                <div className="list-row" key={t.id}>
                  <div className="list-grow">
                    <strong>{t.name}</strong>
                    <small>
                      {passed} of {people.length} passed
                      {t.required ? "" : ", optional"}
                      {t.description ? `. ${t.description}` : ""}
                    </small>
                  </div>
                  {canMark && (
                    <button
                      className="icon-btn"
                      aria-label={`Change ${t.name}`}
                      onClick={() => setForm(t)}
                    >
                      <Pencil size={15} />
                    </button>
                  )}
                </div>
              );
            })}
          </section>
          <section className="card section-card">
            <div className="card-head">
              <div>
                <h2>The team</h2>
              </div>
              <label className="copy-search">
                <Search size={15} />
                <input
                  value={find}
                  placeholder="Find a name"
                  aria-label="Find a name"
                  onChange={(e) => setFind(e.target.value)}
                />
              </label>
            </div>
            {shown.map((p) => {
              const missing = required.filter((t) => p.results[t.id]?.status !== "passed");
              return (
                <div className="list-row" key={p.key}>
                  <Avatar name={p.name} src={p.avatar} size={36} />
                  <div className="list-grow">
                    <strong>{p.name}</strong>
                    <small>
                      {missing.length
                        ? `Missing ${missing.map((t) => t.name).join(", ")}`
                        : required.length
                          ? "Passed everything"
                          : (p.rank ?? "")}
                    </small>
                  </div>
                  <span className="muted train-count">
                    {trainings.filter((t) => p.results[t.id]?.status === "passed").length}/
                    {trainings.length}
                  </span>
                  {canMark && (
                    <button className="btn btn-outline btn-sm" onClick={() => setPerson(p)}>
                      Mark
                    </button>
                  )}
                </div>
              );
            })}
            {!shown.length && <p className="muted">Nobody found.</p>}
          </section>
        </>
      )}

      {person && (
        <Modal
          open
          onClose={() => setPerson(null)}
          title={person.name}
          description="What did they pass?"
        >
          <ul className="att-list">
            {trainings.map((t) => {
              const now = people.find((p) => p.key === person.key)?.results[t.id]?.status ?? null;
              return (
                <li key={t.id}>
                  <span className="att-who">
                    <strong>{t.name}</strong>
                  </span>
                  <span className="segmented att-pick" role="group" aria-label={t.name}>
                    {(
                      [
                        ["passed", "Passed"],
                        ["failed", "Failed"],
                        [null, "Not yet"],
                      ] as const
                    ).map(([v, label]) => (
                      <button
                        key={label}
                        type="button"
                        aria-pressed={now === v}
                        disabled={mark.isPending}
                        className={now === v ? "is-active" : ""}
                        onClick={() =>
                          now !== v &&
                          mark.mutate({ trainingId: t.id, people: [person.key], status: v })
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </span>
                </li>
              );
            })}
          </ul>
        </Modal>
      )}
      {group && (
        <GroupMark
          trainings={trainings}
          people={people}
          busy={mark.isPending}
          onClose={() => setGroup(false)}
          onSave={(v) =>
            mark.mutate(v, {
              onSuccess: () => {
                toast.success(`Saved for ${v.people.length}.`);
                setGroup(false);
              },
            })
          }
        />
      )}
      {form && (
        <TrainingForm start={form} workspaceId={workspaceId} onClose={() => setForm(null)} />
      )}
    </div>
  );
}

function State({ status, required }: { status: Mark; required: boolean }) {
  if (status === "passed")
    return (
      <span className="train-state is-good">
        <Check size={15} /> Passed
      </span>
    );
  if (status === "failed")
    return (
      <span className="train-state is-bad">
        <X size={15} /> Not passed
      </span>
    );
  return <span className="train-state">{required ? "Still to do" : "Optional"}</span>;
}

function TrainingForm({
  start,
  workspaceId,
  onClose,
}: {
  start: Partial<Training>;
  workspaceId: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const saveFn = useServerFn(saveTraining);
  const removeFn = useServerFn(deleteTraining);
  const [name, setName] = useState(start.name ?? "");
  const [description, setDescription] = useState(start.description ?? "");
  const [required, setRequired] = useState(start.required ?? true);
  const done = () => {
    void client.invalidateQueries({ queryKey: ["trainings", workspaceId] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          id: workspaceId,
          ...(start.id ? { trainingId: start.id } : {}),
          name,
          description,
          required,
        },
      }),
    onSuccess: done,
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => removeFn({ data: { id: workspaceId, trainingId: start.id! } }),
    onSuccess: done,
    onError: (e) => toast.error(e.message),
  });
  return (
    <Modal open onClose={onClose} title={start.id ? "Change training" : "New training"}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Name">
          <input
            autoFocus
            required
            minLength={2}
            maxLength={60}
            value={name}
            placeholder="Basic Training"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="What it covers (optional)">
          <textarea
            rows={3}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
        <div className="switch-line">
          <span>
            <strong>Everyone needs it</strong>
            <small>Shows as missing until they pass.</small>
          </span>
          <Toggle label="Everyone needs it" checked={required} onChange={setRequired} />
        </div>
        <div className="form-actions">
          {start.id && (
            <button
              type="button"
              className="btn btn-ghost bad"
              onClick={() =>
                void confirmed(`Delete ${start.name}?`, {
                  body: "Everyone's result for it is deleted too.",
                  confirmLabel: "Delete",
                  danger: true,
                }).then((ok) => ok && remove.mutate())
              }
            >
              Delete
            </button>
          )}
          <button className="btn btn-light" disabled={save.isPending}>
            Save
          </button>
        </div>
      </form>
    </Modal>
  );
}

function GroupMark({
  trainings,
  people,
  busy,
  onClose,
  onSave,
}: {
  trainings: Training[];
  people: TrainingPerson[];
  busy: boolean;
  onClose: () => void;
  onSave: (v: { trainingId: string; people: string[]; status: "passed" | "failed" }) => void;
}) {
  const [training, setTraining] = useState(trainings[0]!.id);
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <Modal open onClose={onClose} title="Mark a group">
      <Field label="Training" block>
        <Select
          label="Training"
          value={training}
          onChange={setTraining}
          options={trainings.map((t) => ({ value: t.id, label: t.name }))}
        />
      </Field>
      <div className="pick-checks">
        {people.map((p) => (
          <Checkbox
            key={p.key}
            label={p.name}
            hint={p.results[training]?.status === "passed" ? "Passed already" : p.rank}
            checked={picked.includes(p.key)}
            onChange={(on) =>
              setPicked((all) => (on ? [...all, p.key] : all.filter((k) => k !== p.key)))
            }
          />
        ))}
      </div>
      <div className="form-actions">
        <button
          className="btn btn-outline"
          disabled={!picked.length || busy}
          onClick={() => onSave({ trainingId: training, people: picked, status: "failed" })}
        >
          They failed
        </button>
        <button
          className="btn btn-light"
          disabled={!picked.length || busy}
          onClick={() => onSave({ trainingId: training, people: picked, status: "passed" })}
        >
          They passed
        </button>
      </div>
    </Modal>
  );
}

function Attendance({ workspaceId }: { workspaceId: string }) {
  const load = useServerFn(attendanceReport);
  const q = useQuery({
    queryKey: ["attendance-report", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  const { taken, people } = q.data;
  if (!taken)
    return (
      <Empty
        title="No attendance taken yet"
        text="On a session that has started, the host presses Attendance and marks who came. It can also be done with commands in the game."
        action={
          <Link
            to="/w/$workspaceId/sessions"
            params={{ workspaceId }}
            className="btn btn-outline btn-sm"
          >
            Go to sessions
          </Link>
        }
      />
    );
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>The last 90 days</h2>
          <p>
            {taken} {taken === 1 ? "session" : "sessions"} with attendance. People who miss the most
            come first.
          </p>
        </div>
      </div>
      <div className="att-table" role="table" aria-label="Attendance">
        <div role="row" className="att-table-head">
          <span role="columnheader">Name</span>
          <span role="columnheader">Signed up</span>
          <span role="columnheader">Came</span>
          <span role="columnheader">Late</span>
          <span role="columnheader">Missed</span>
        </div>
        {people.map((p) => (
          <div role="row" key={p.key}>
            <span role="cell" className="att-table-who">
              <Avatar name={p.name} src={p.avatar} size={28} />
              <strong>{p.name}</strong>
            </span>
            <span role="cell">{p.signedUp}</span>
            <span role="cell">{p.came}</span>
            <span role="cell">{p.late}</span>
            <span role="cell" className={p.missed ? "bad-text" : ""}>
              {p.missed}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

const COMMANDS: [string, string][] = [
  ["/here", "Staff check themselves in"],
  ["/attend AlexRivera", "The host marks someone as here. The start of a name is enough"],
  ["/attend all", "Everyone on staff in the server is here"],
  ["/late AlexRivera", "They came late"],
  ["/absent AlexRivera", "They didn't come"],
  ["/excused AlexRivera", "They had a good reason"],
  ["/attendance", "Shows who is marked so far"],
];

function GameSetup({ workspaceId, hasKey }: { workspaceId: string; hasKey: boolean }) {
  const [copied, setCopied] = useState(false);
  const url = import.meta.env["VITE_SUPABASE_URL"] as string;
  const anon = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string;
  const script = attendanceScript.replace(
    /local CONFIG = \{[\s\S]*?\n\}/,
    () => `local CONFIG = {
\tGAME_KEY = "paste-your-game-key-here",
\tAPI_URL = "${url}/rest/v1/rpc/mantra_game_attendance",
\tAPI_KEY = "${anon}",
}`,
  );
  return (
    <>
      <section className="card section-card">
        <div className="card-head">
          <div>
            <h2>Take attendance in your Roblox game</h2>
            <p>People type a command in the game chat and it shows up here.</p>
          </div>
        </div>
        <ol className="connect-steps">
          <li>
            <span className="step-dot">1</span>
            <div>
              <strong>Have a game key</strong>
              <p>
                {hasKey
                  ? "You already have one. Use the same key as your activity script."
                  : "Make one in Admin portal → Game, Trello & API. It's shown once, so keep it somewhere safe."}
              </p>
            </div>
            {!hasKey && (
              <Link
                to="/w/$workspaceId/settings"
                params={{ workspaceId }}
                search={{ tab: "connections" }}
                className="btn btn-light btn-sm"
              >
                Get a key
              </Link>
            )}
          </li>
          <li>
            <span className="step-dot">2</span>
            <div>
              <strong>Add the script</strong>
              <p>
                In Roblox Studio, add a Script to <code>ServerScriptService</code>, paste this in
                and put your game key in <code>GAME_KEY</code>.
              </p>
            </div>
            <button
              className="btn btn-outline btn-sm"
              onClick={() =>
                void navigator.clipboard.writeText(script).then(
                  () => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  },
                  () => toast.error("Your browser didn't let Mantra copy it."),
                )
              }
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
              {copied ? "Copied" : "Copy script"}
            </button>
          </li>
          <li>
            <span className="step-dot">3</span>
            <div>
              <strong>Allow HTTP requests</strong>
              <p>Game Settings → Security → Allow HTTP Requests. Then publish your game.</p>
            </div>
          </li>
        </ol>
      </section>
      <section className="card section-card">
        <div className="card-head">
          <div>
            <h2>Commands</h2>
            <p>
              They count for the session that is on now. Marking other people works for the host and
              for anyone who can plan sessions, once their Roblox account is linked.
            </p>
          </div>
        </div>
        <dl className="command-list">
          {COMMANDS.map(([c, what]) => (
            <div key={c}>
              <dt>
                <code>{c}</code>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
