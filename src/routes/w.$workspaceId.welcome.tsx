import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, Check, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Avatar, ErrorNote, Field, PageHeader, Spinner } from "@/components/mantra/ui";
import { Checkbox } from "@/components/mantra/blocks";
import { Select } from "@/components/mantra/controls";
import { AgreeSheet } from "@/components/mantra/agree-sheet";
import { useWorkspace } from "@/lib/mantra/hooks";
import { onboardingSetup, saveChecklist, saveRules } from "@/lib/mantra/onboarding.functions";

export const Route = createFileRoute("/w/$workspaceId/welcome")({
  head: () => ({
    meta: [{ title: "Mantra Rules & new staff" }, { name: "robots", content: "noindex" }],
  }),
  component: WelcomeSetup,
});

type Setup = Awaited<ReturnType<typeof onboardingSetup>>;
interface Draft {
  key: string;
  id?: string;
  kind: "guide" | "training" | "session";
  title: string;
  body: string;
  document_id: string | null;
  training_id: string | null;
}

function WelcomeSetup() {
  const { workspaceId } = Route.useParams();
  const load = useServerFn(onboardingSetup);
  const q = useQuery({
    queryKey: ["onboarding", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  return (
    <div className="page">
      <PageHeader
        title="Rules & new staff"
        text="What people read and agree to when they join your workspace, and their first steps after that."
      />
      <Rules workspaceId={workspaceId} rules={q.data.rules} />
      <Checklist workspaceId={workspaceId} setup={q.data} />
      <People setup={q.data} />
    </div>
  );
}

const EXAMPLE = `# Be respectful
Treat staff and players the way you want to be treated. No harassment, slurs or drama.

# Be active
Reach the weekly goal, or ask for leave before you go away.

# Use your permissions fairly
- Always add proof to a punishment
- Never punish someone because of a personal argument
- Don't share staff chats outside the team`;

function Rules({ workspaceId, rules }: { workspaceId: string; rules: Setup["rules"] }) {
  const ws = useWorkspace(workspaceId).data;
  const client = useQueryClient();
  const saveFn = useServerFn(saveRules);
  const [text, setText] = useState(rules.text);
  const [askAgain, setAskAgain] = useState(false);
  const [preview, setPreview] = useState(false);
  const save = useMutation({
    mutationFn: () => saveFn({ data: { id: workspaceId, text, askAgain } }),
    onSuccess: () => {
      toast.success(text.trim() ? "Rules saved." : "Rules taken away.");
      setAskAgain(false);
      void client.invalidateQueries({ queryKey: ["onboarding", workspaceId] });
      void client.invalidateQueries({ queryKey: ["ws-rules", workspaceId] });
    },
    onError: (e) => toast.error(e.message),
  });
  const changed = text.trim() !== rules.text;
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>Workspace rules</h2>
          <p>
            These are your own rules, not Mantra's. Everyone reads them and agrees before they get
            in. Leave it empty if you don't want any.
          </p>
        </div>
        {!text.trim() && (
          <button className="btn btn-outline btn-sm" onClick={() => setText(EXAMPLE)}>
            Start from an example
          </button>
        )}
      </div>
      <textarea
        className="doc-editor rules-text"
        rows={12}
        maxLength={10000}
        aria-label="Workspace rules"
        value={text}
        placeholder="Write your rules here…"
        onChange={(e) => setText(e.target.value)}
      />
      <p className="field-hint">Start a line with # for a heading, or - for a list.</p>
      {rules.version > 0 && !!rules.text && changed && !!text.trim() && (
        <Checkbox
          label="Ask everyone to agree again"
          hint="Turn this on for real changes. Leave it off when you only fixed a typo."
          checked={askAgain}
          onChange={setAskAgain}
        />
      )}
      <div className="form-actions">
        <button
          className="btn btn-outline"
          disabled={!text.trim()}
          onClick={() => setPreview(true)}
        >
          See what they see
        </button>
        <button
          className="btn btn-light"
          disabled={!changed || save.isPending}
          onClick={() => save.mutate()}
        >
          Save rules
        </button>
      </div>
      {preview && ws && (
        <AgreeSheet
          from={ws.name}
          icon={ws.icon_url ?? ws.roblox_group_icon}
          title={`Welcome to ${ws.name}`}
          intro="Read the rules before you start. The people who run this workspace wrote them."
          text={text}
          onAgree={() => Promise.resolve({ at: new Date().toISOString() })}
          onClose={() => setPreview(false)}
          closeLabel="Close the preview"
        />
      )}
    </section>
  );
}

const toDrafts = (steps: Setup["steps"]): Draft[] =>
  steps.map((s) => ({
    key: s.id,
    id: s.id,
    kind: s.kind,
    title: s.title,
    body: s.body ?? "",
    document_id: s.document_id,
    training_id: s.training_id,
  }));

function Checklist({ workspaceId, setup }: { workspaceId: string; setup: Setup }) {
  const client = useQueryClient();
  const saveFn = useServerFn(saveChecklist);
  const [steps, setSteps] = useState(() => toDrafts(setup.steps));
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setSteps(toDrafts(setup.steps));
  }, [setup.steps, dirty]);
  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          id: workspaceId,
          steps: steps.map((s) => ({
            ...(s.id ? { id: s.id } : {}),
            kind: s.kind,
            title: s.title,
            body: s.body || null,
            document_id: s.document_id,
            training_id: s.training_id,
          })),
        },
      }),
    onSuccess: async () => {
      toast.success("Checklist saved.");
      await client.invalidateQueries({ queryKey: ["onboarding", workspaceId] });
      setDirty(false);
      void client.invalidateQueries({ queryKey: ["checklist", workspaceId] });
    },
    onError: (e) => toast.error(e.message),
  });
  const change = (next: Draft[]) => {
    setSteps(next);
    setDirty(true);
  };
  const set = (i: number, patch: Partial<Draft>) =>
    change(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, by: number) => {
    const next = [...steps];
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s!);
    change(next);
  };
  const add = (kind: Draft["kind"]) =>
    change([
      ...steps,
      {
        key: crypto.randomUUID(),
        kind,
        title:
          kind === "guide"
            ? "Read the handbook"
            : kind === "training"
              ? "Pass a training"
              : "Join a session",
        body: "",
        document_id: kind === "guide" ? (setup.documents[0]?.id ?? null) : null,
        training_id: kind === "training" ? (setup.trainings[0]?.id ?? null) : null,
      },
    ]);
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>Checklist for new staff</h2>
          <p>
            Guides have to be read to the end and agreed to. Trainings and sessions finish by
            themselves once a host marks them.
          </p>
        </div>
      </div>
      {steps.map((s, i) => (
        <div className="step-edit" key={s.key}>
          <div className="step-edit-order">
            <button
              className="icon-btn"
              aria-label={`Move ${s.title} up`}
              disabled={i === 0}
              onClick={() => move(i, -1)}
            >
              <ArrowUp size={15} />
            </button>
            <button
              className="icon-btn"
              aria-label={`Move ${s.title} down`}
              disabled={i === steps.length - 1}
              onClick={() => move(i, 1)}
            >
              <ArrowDown size={15} />
            </button>
          </div>
          <div className="step-edit-main">
            <div className="form-row">
              <Field label={`Step ${i + 1}`}>
                <input
                  value={s.title}
                  maxLength={80}
                  onChange={(e) => set(i, { title: e.target.value })}
                />
              </Field>
              {s.kind === "guide" && (
                <Field label="What to read" block>
                  <Select
                    label="What to read"
                    value={s.document_id ?? ""}
                    onChange={(v) => set(i, { document_id: v || null })}
                    options={[
                      { value: "", label: "Write it here" },
                      ...setup.documents.map((d) => ({ value: d.id, label: d.title })),
                    ]}
                  />
                </Field>
              )}
              {s.kind === "training" && (
                <Field label="Training" block>
                  <Select
                    label="Training"
                    value={s.training_id ?? ""}
                    onChange={(v) => set(i, { training_id: v })}
                    options={setup.trainings.map((t) => ({ value: t.id, label: t.name }))}
                  />
                </Field>
              )}
            </div>
            {s.kind === "guide" && !s.document_id && (
              <textarea
                rows={4}
                maxLength={5000}
                aria-label={`Text for ${s.title}`}
                placeholder="What should they read?"
                value={s.body}
                onChange={(e) => set(i, { body: e.target.value })}
              />
            )}
            {s.kind === "session" && (
              <p className="field-hint">Done the first time they're marked as here.</p>
            )}
          </div>
          <button
            className="icon-btn"
            aria-label={`Remove ${s.title}`}
            onClick={() => change(steps.filter((_, j) => j !== i))}
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <div className="row-actions step-add">
        <button className="btn btn-outline btn-sm" onClick={() => add("guide")}>
          <Plus size={14} /> A guide to read
        </button>
        <button
          className="btn btn-outline btn-sm"
          disabled={!setup.trainings.length}
          title={setup.trainings.length ? undefined : "Add a training first"}
          onClick={() => add("training")}
        >
          <Plus size={14} /> A training to pass
        </button>
        <button className="btn btn-outline btn-sm" onClick={() => add("session")}>
          <Plus size={14} /> A session to join
        </button>
      </div>
      {dirty && (
        <div className="form-actions">
          <button className="btn btn-ghost" onClick={() => setDirty(false)}>
            Undo changes
          </button>
          <button className="btn btn-light" disabled={save.isPending} onClick={() => save.mutate()}>
            Save checklist
          </button>
        </div>
      )}
    </section>
  );
}

function People({ setup }: { setup: Setup }) {
  const total = setup.steps.length;
  const hasRules = !!setup.rules.text;
  if (!total && !hasRules) return null;
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>Where everyone is</h2>
        </div>
      </div>
      {setup.people.map((p) => (
        <div className="list-row" key={p.key}>
          <Avatar name={p.name} src={p.avatar} size={34} />
          <div className="list-grow">
            <strong>{p.name}</strong>
            {p.rank && <small>{p.rank}</small>}
          </div>
          {hasRules && (
            <span className={`train-state ${p.agreedAt ? "is-good" : ""}`}>
              {p.agreedAt ? (
                <>
                  <Check size={15} /> Agreed {new Date(p.agreedAt).toLocaleDateString()}
                </>
              ) : (
                "Rules not agreed yet"
              )}
            </span>
          )}
          {total > 0 && (
            <span className="muted train-count">
              {p.done}/{total}
            </span>
          )}
        </div>
      ))}
    </section>
  );
}
