import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ClipboardCheck, ExternalLink, Link2, Plus, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import {
  Avatar,
  Empty,
  ErrorNote,
  Field,
  Modal,
  PageHeader,
  Spinner,
} from "@/components/mantra/ui";
import { asked, Checkbox, confirmed } from "@/components/mantra/blocks";
import { DatePicker, dateKey } from "@/components/mantra/controls";
import {
  addTaskProof,
  createTasks,
  deleteTask,
  listTasks,
  removeTaskProof,
  reviewTask,
  sendTask,
  type StaffTask,
} from "@/lib/mantra/tasks.functions";
import { listPeople } from "@/lib/mantra/training.functions";

export const Route = createFileRoute("/w/$workspaceId/tasks")({
  head: () => ({ meta: [{ title: "Mantra Tasks" }, { name: "robots", content: "noindex" }] }),
  component: TasksPage,
});

type Tab = "mine" | "review" | "all";

function TasksPage() {
  const { workspaceId } = Route.useParams();
  const load = useServerFn(listTasks);
  const q = useQuery({
    queryKey: ["tasks", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
    refetchInterval: 30000,
  });
  const [picked, setTab] = useState<Tab | null>(null);
  const [giving, setGiving] = useState(false);
  // Start on what's waiting, then stay on that tab when the last one is done.
  const first: Tab | null = !q.data
    ? null
    : q.data.canGive && q.data.tasks.some((t) => t.status === "review")
      ? "review"
      : "mine";
  useEffect(() => {
    if (first) setTab((now) => now ?? first);
  }, [first]);
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  const { me, owner, canGive, tasks } = q.data;
  const mine = tasks.filter((t) => t.assignee_id === me);
  const review = tasks.filter((t) => t.status === "review");
  const tab = picked ?? first;
  const order = { returned: 0, open: 1, review: 2, done: 3 };
  const list = (tab === "mine" ? mine : tab === "review" ? review : tasks)
    .slice()
    .sort(
      (a, b) =>
        order[a.status] - order[b.status] ||
        (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999") ||
        b.created_at.localeCompare(a.created_at),
    );
  return (
    <div className="page">
      <PageHeader
        title="Tasks"
        text="Do the task, add proof, and send it in. Someone else checks it before it counts as done."
        actions={
          canGive && (
            <button className="btn btn-light" onClick={() => setGiving(true)}>
              <Plus size={16} /> Give a task
            </button>
          )
        }
      />
      {canGive && (
        <div className="segmented" role="tablist">
          {(
            [
              ["mine", "My tasks", mine.filter((t) => t.status !== "done").length],
              ["review", "To check", review.length],
              ["all", "Everyone's", 0],
            ] as const
          ).map(([t, label, n]) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "is-active" : ""}
              onClick={() => setTab(t)}
            >
              {label}
              {n > 0 && ` (${n})`}
            </button>
          ))}
        </div>
      )}
      {!list.length ? (
        <Empty
          icon={<ClipboardCheck size={22} />}
          title={tab === "review" ? "Nothing to check" : "No tasks"}
          text={
            tab === "review"
              ? "When someone sends proof, it waits here for you."
              : tab === "mine"
                ? "When someone gives you a task, it shows up here."
                : "Give someone a task to get started."
          }
        />
      ) : (
        <div className="task-list">
          {list.map((t) => (
            <TaskCard
              key={t.id}
              t={t}
              workspaceId={workspaceId}
              mine={t.assignee_id === me}
              canCheck={canGive && (t.assignee_id !== me || owner)}
              canDelete={canGive}
            />
          ))}
        </div>
      )}
      {giving && <GiveTask workspaceId={workspaceId} onClose={() => setGiving(false)} />}
    </div>
  );
}

const STATUS = {
  open: "To do",
  returned: "Sent back",
  review: "Being checked",
  done: "Done",
} as const;

function due(t: StaffTask) {
  if (!t.due_at) return null;
  const at = new Date(t.due_at);
  const late = t.status !== "done" && t.status !== "review" && at.getTime() < Date.now();
  const day = at.toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  return { late, text: late ? `was due ${day}` : `due ${day}` };
}

function TaskCard({
  t,
  workspaceId,
  mine,
  canCheck,
  canDelete,
}: {
  t: StaffTask;
  workspaceId: string;
  mine: boolean;
  canCheck: boolean;
  canDelete: boolean;
}) {
  const client = useQueryClient();
  const addFn = useServerFn(addTaskProof);
  const dropFn = useServerFn(removeTaskProof);
  const sendFn = useServerFn(sendTask);
  const reviewFn = useServerFn(reviewTask);
  const deleteFn = useServerFn(deleteTask);
  const file = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState(t.proof_note ?? "");
  const opts = {
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["tasks", workspaceId] });
      void client.invalidateQueries({ queryKey: ["mod-summary", workspaceId] });
    },
    onError: (e: Error) => void toast.error(e.message),
  };
  const ids = { id: workspaceId, taskId: t.id };
  const add = useMutation({
    mutationFn: (v: { link?: string; file?: { name: string; dataUrl: string } }) =>
      addFn({ data: { ...ids, ...v } }),
    ...opts,
  });
  const drop = useMutation({
    mutationFn: (index: number) => dropFn({ data: { ...ids, index } }),
    ...opts,
  });
  const send = useMutation({ mutationFn: () => sendFn({ data: { ...ids, note } }), ...opts });
  const check = useMutation({
    mutationFn: (v: { approve: boolean; note: string }) => reviewFn({ data: { ...ids, ...v } }),
    ...opts,
  });
  const remove = useMutation({ mutationFn: () => deleteFn({ data: ids }), ...opts });
  const working = mine && (t.status === "open" || t.status === "returned");
  const when = due(t);

  const upload = (f: File | undefined) => {
    if (!f) return;
    if (f.size > 8 * 1_048_576) return void toast.error("Pick a file under 8 MB.");
    const r = new FileReader();
    r.onload = () =>
      add.mutate({ file: { name: f.name.slice(0, 120), dataUrl: String(r.result) } });
    r.onerror = () => toast.error("That file could not be read.");
    r.readAsDataURL(f);
  };

  return (
    <article className="card task">
      <div className="task-head">
        <div className="list-grow">
          <h3>{t.title}</h3>
          <small>
            {mine ? `From ${t.created_by_name ?? "your team"}` : `For ${t.assignee_name}`}
            {when && (
              <>
                {", "}
                <span className={when.late ? "bad-text" : ""}>{when.text}</span>
              </>
            )}
          </small>
        </div>
        <span className={`task-status is-${t.status}`}>{STATUS[t.status]}</span>
        {canDelete && (
          <button
            className="icon-btn"
            aria-label={`Delete ${t.title}`}
            onClick={() =>
              void confirmed("Delete this task?", {
                body: "Its proof is deleted too.",
                confirmLabel: "Delete",
                danger: true,
              }).then((ok) => ok && remove.mutate())
            }
          >
            <Trash2 size={15} />
          </button>
        )}
      </div>
      {t.details && <p className="task-details">{t.details}</p>}
      {t.review_note && t.status !== "review" && (
        <p className="task-note">
          <b>{t.reviewed_by_name ?? "Reviewer"}:</b> {t.review_note}
        </p>
      )}
      {t.proof.length > 0 && (
        <ul className="task-proof">
          {t.proof.map((p, i) => (
            <li key={i}>
              {p.kind === "file" && p.url && p.type?.startsWith("image/") ? (
                <a href={p.url} target="_blank" rel="noopener noreferrer">
                  <img src={p.url} alt={p.name} loading="lazy" />
                </a>
              ) : p.kind === "file" && p.url ? (
                <video src={p.url} controls preload="metadata" aria-label={p.name} />
              ) : (
                <a href={p.url} target="_blank" rel="noopener noreferrer nofollow">
                  <ExternalLink size={14} /> {p.name}
                </a>
              )}
              {working && (
                <button
                  type="button"
                  className="icon-btn task-proof-x"
                  aria-label={`Remove ${p.name}`}
                  disabled={drop.isPending}
                  onClick={() => drop.mutate(i)}
                >
                  <X size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!working && t.proof_note && (
        <p className="task-note">
          <b>{t.assignee_name}:</b> {t.proof_note}
        </p>
      )}
      {working && (
        <div className="task-work">
          <input
            ref={file}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
            onChange={(e) => {
              upload(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <div className="row-actions">
            <button
              className="btn btn-outline btn-sm"
              disabled={add.isPending}
              onClick={() => file.current?.click()}
            >
              <Upload size={14} /> {add.isPending ? "Adding…" : "Add a screenshot or clip"}
            </button>
            <button
              className="btn btn-outline btn-sm"
              disabled={add.isPending}
              onClick={() =>
                void asked("Add a link", {
                  body: "To a video, document or message that shows it's done.",
                  input: { placeholder: "https://", required: true, maxLength: 500 },
                  confirmLabel: "Add link",
                }).then((link) => link && add.mutate({ link }))
              }
            >
              <Link2 size={14} /> Add a link
            </button>
          </div>
          {t.proof.length > 0 && (
            <>
              <input
                value={note}
                maxLength={1000}
                aria-label="Anything to add?"
                placeholder="Anything to add? (optional)"
                onChange={(e) => setNote(e.target.value)}
              />
              <button
                className="btn btn-light"
                disabled={send.isPending || add.isPending}
                onClick={() => send.mutate()}
              >
                Send in for review
              </button>
            </>
          )}
        </div>
      )}
      {t.status === "review" && mine && !canCheck && (
        <p className="muted task-wait">Someone else on the team is checking this.</p>
      )}
      {t.status === "review" && canCheck && (
        <div className="promo-actions">
          <button
            className="btn btn-outline btn-sm"
            disabled={check.isPending}
            onClick={() =>
              void asked("Send it back?", {
                kind: "return",
                about: { label: "Task", text: t.title },
                input: { placeholder: "What's missing?", required: true, multiline: true },
                confirmLabel: "Send back",
              }).then((n) => n && check.mutate({ approve: false, note: n }))
            }
          >
            Send back
          </button>
          <button
            className="btn btn-light btn-sm"
            disabled={check.isPending}
            onClick={() =>
              void confirmed("Is it done?", {
                kind: "approve",
                about: { label: t.assignee_name, text: t.title },
                confirmLabel: "Approve",
              }).then((ok) => ok && check.mutate({ approve: true, note: "" }))
            }
          >
            Approve
          </button>
        </div>
      )}
    </article>
  );
}

function GiveTask({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const client = useQueryClient();
  const create = useServerFn(createTasks);
  const loadPeople = useServerFn(listPeople);
  const people = useQuery({
    queryKey: ["people", workspaceId],
    queryFn: () => loadPeople({ data: { id: workspaceId } }),
    staleTime: 60000,
  });
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [hasDue, setHasDue] = useState(true);
  const [day, setDay] = useState(dateKey(new Date(Date.now() + 7 * 86400000)));
  const run = useMutation({
    mutationFn: () =>
      create({
        data: {
          id: workspaceId,
          title,
          details,
          people: picked,
          // The end of that day where the person giving it lives.
          due_at: hasDue ? new Date(`${day}T23:59:00`).toISOString() : null,
        },
      }),
    onSuccess: (r) => {
      toast.success(r.given === 1 ? "Task given." : `Given to ${r.given} people.`);
      void client.invalidateQueries({ queryKey: ["tasks", workspaceId] });
      void client.invalidateQueries({ queryKey: ["mod-summary", workspaceId] });
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  const list = (people.data ?? []).filter((p) => p.userId);
  return (
    <Modal open onClose={onClose} title="Give a task">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate();
        }}
      >
        <Field label="What needs doing?">
          <input
            autoFocus
            required
            minLength={2}
            maxLength={120}
            value={title}
            placeholder="Host two shifts this week"
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Details (optional)" hint="Say what proof you want to see.">
          <textarea
            rows={3}
            maxLength={2000}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
          />
        </Field>
        <Field label="Who?" block>
          {people.isPending ? (
            <Spinner />
          ) : !list.length ? (
            <p className="muted">Nobody has joined this workspace on the website yet.</p>
          ) : (
            <div className="pick-checks">
              {list.map((p) => (
                <Checkbox
                  key={p.key}
                  label={
                    <span className="pick-name">
                      <Avatar name={p.name} src={p.avatar} size={22} /> {p.name}
                    </span>
                  }
                  checked={picked.includes(p.userId!)}
                  onChange={(on) =>
                    setPicked((all) =>
                      on ? [...all, p.userId!] : all.filter((x) => x !== p.userId),
                    )
                  }
                />
              ))}
            </div>
          )}
        </Field>
        <Checkbox label="It has a due date" checked={hasDue} onChange={setHasDue} />
        {hasDue && (
          <Field label="Due" block>
            <DatePicker value={day} onChange={setDay} min={dateKey(new Date())} />
          </Field>
        )}
        <div className="form-actions">
          <button
            className="btn btn-light"
            disabled={!picked.length || title.trim().length < 2 || run.isPending}
          >
            {picked.length > 1 ? `Give to ${picked.length} people` : "Give task"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
