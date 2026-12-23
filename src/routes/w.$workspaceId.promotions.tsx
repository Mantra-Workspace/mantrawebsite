import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Pencil, Plus, TrendingUp, X } from "lucide-react";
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
import { Checkbox, confirmed } from "@/components/mantra/blocks";
import { Select } from "@/components/mantra/controls";
import type { PromotionRule } from "@/lib/mantra/people";
import {
  decidePromotion,
  deletePromotionRule,
  promotionBoard,
  savePromotionRule,
  type PromotionSuggestion,
} from "@/lib/mantra/training.functions";

export const Route = createFileRoute("/w/$workspaceId/promotions")({
  head: () => ({ meta: [{ title: "Mantra Promotions" }, { name: "robots", content: "noindex" }] }),
  component: PromotionsPage,
});

type Board = Awaited<ReturnType<typeof promotionBoard>>;

function PromotionsPage() {
  const { workspaceId } = Route.useParams();
  const client = useQueryClient();
  const load = useServerFn(promotionBoard);
  const decideFn = useServerFn(decidePromotion);
  const key = ["promotions", workspaceId];
  const q = useQuery({ queryKey: key, queryFn: () => load({ data: { id: workspaceId } }) });
  const [form, setForm] = useState<Partial<PromotionRule> | null>(null);
  const decide = useMutation({
    mutationFn: (v: { s: PromotionSuggestion; decision: "approved" | "later" }) =>
      decideFn({
        data: { id: workspaceId, ruleId: v.s.ruleId, person: v.s.person, decision: v.decision },
      }),
    onSuccess: (_r, v) => {
      toast.success(
        v.decision === "approved"
          ? `${v.s.name}'s promotion is on their record. Change their rank in Roblox to finish it.`
          : `${v.s.name} comes back in two weeks if they're still ready.`,
      );
      void client.invalidateQueries({ queryKey: key });
      void client.invalidateQueries({ queryKey: ["records", "staff_actions", workspaceId] });
    },
    onError: (e) => toast.error(e.message),
  });
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending) return <Spinner />;
  const { rules, list } = q.data;
  const ready = list.filter((s) => s.ready);
  const close = list.filter((s) => !s.ready).slice(0, 10);

  const card = (s: PromotionSuggestion) => (
    <article className="card promo" key={`${s.ruleId}${s.person}`}>
      <div className="promo-who">
        <Avatar name={s.name} src={s.avatar} size={40} />
        <div className="list-grow">
          <strong>{s.name}</strong>
          <small>
            {s.rank ?? "No rank"}
            {s.toRank ? ` to ${s.toRank}` : `, for ${s.rule}`}
          </small>
        </div>
      </div>
      <ul className="promo-checks">
        {s.checks.map((c) => (
          <li key={c.label} className={c.ok ? "is-ok" : ""}>
            {c.ok ? <Check size={15} /> : <X size={15} />} {c.label}
          </li>
        ))}
      </ul>
      {s.ready && (
        <div className="promo-actions">
          <button
            className="btn btn-outline btn-sm"
            disabled={decide.isPending}
            onClick={() => decide.mutate({ s, decision: "later" })}
          >
            Not now
          </button>
          <button
            className="btn btn-light btn-sm"
            disabled={decide.isPending}
            onClick={() =>
              void confirmed(`Promote ${s.name}?`, {
                kind: "approve",
                body: `It goes on their record${s.toRank ? ` as a promotion to ${s.toRank}` : ""} and they get a message. Their rank in Roblox doesn't change by itself.`,
                about: { label: "Why", text: s.checks.map((c) => c.label).join(", ") },
                confirmLabel: "Approve promotion",
              }).then((ok) => ok && decide.mutate({ s, decision: "approved" }))
            }
          >
            Promote
          </button>
        </div>
      )}
    </article>
  );

  return (
    <div className="page">
      <PageHeader
        title="Ready for a promotion"
        text="You set the rules, Mantra shows who meets them, and you decide."
        actions={
          <button className="btn btn-light" onClick={() => setForm({})}>
            <Plus size={16} /> New rule
          </button>
        }
      />
      {!rules.length ? (
        <Empty
          icon={<TrendingUp size={22} />}
          title="No rules yet"
          text="For example: 3 weeks over the goal, no warnings in 30 days, and passed Basic Training."
          action={
            <button className="btn btn-light btn-sm" onClick={() => setForm({})}>
              <Plus size={14} /> Make the first rule
            </button>
          }
        />
      ) : (
        <>
          <section className="card section-card">
            {rules.map((r) => (
              <div className="list-row" key={r.id}>
                <div className="list-grow">
                  <strong>{r.name}</strong>
                  <small>{describe(r, q.data)}</small>
                </div>
                <button
                  className="icon-btn"
                  aria-label={`Change ${r.name}`}
                  onClick={() => setForm(r)}
                >
                  <Pencil size={15} />
                </button>
              </div>
            ))}
          </section>
          <h2 className="promo-title">Ready now</h2>
          {ready.length ? (
            <div className="promo-grid">{ready.map(card)}</div>
          ) : (
            <p className="muted">Nobody meets a whole rule right now.</p>
          )}
          {close.length > 0 && (
            <>
              <h2 className="promo-title">Getting there</h2>
              <div className="promo-grid">{close.map(card)}</div>
            </>
          )}
        </>
      )}
      {form && (
        <RuleForm
          start={form}
          board={q.data}
          workspaceId={workspaceId}
          onClose={() => setForm(null)}
        />
      )}
    </div>
  );
}

function describe(r: PromotionRule, b: Board) {
  const parts = [
    r.weeks ? `${r.weeks} ${r.weeks === 1 ? "week" : "weeks"} over the goal` : null,
    r.clean_days ? `no warnings in ${r.clean_days} days` : null,
    ...r.training_ids.flatMap((id) => {
      const t = b.trainings.find((x) => x.id === id);
      return t ? [`passed ${t.name}`] : [];
    }),
    r.min_attended ? `${r.min_attended} sessions attended in 90 days` : null,
  ].filter(Boolean);
  const who = [r.from_rank ?? "Anyone", r.to_rank && `to ${r.to_rank}`].filter(Boolean).join(" ");
  return `${who}: ${parts.join(", ")}`;
}

const numbers = (list: number[], none: string, label: (n: number) => string) =>
  list.map((n) => ({ value: String(n), label: n ? label(n) : none }));

function RuleForm({
  start,
  board,
  workspaceId,
  onClose,
}: {
  start: Partial<PromotionRule>;
  board: Board;
  workspaceId: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const saveFn = useServerFn(savePromotionRule);
  const removeFn = useServerFn(deletePromotionRule);
  const [name, setName] = useState(start.name ?? "");
  const [from, setFrom] = useState(start.from_rank ?? "");
  const [to, setTo] = useState(start.to_rank ?? "");
  const [weeks, setWeeks] = useState(String(start.weeks ?? 3));
  const [clean, setClean] = useState(String(start.clean_days ?? 30));
  const [attended, setAttended] = useState(String(start.min_attended ?? 0));
  const [needs, setNeeds] = useState<string[]>(
    (start.training_ids ?? []).filter((id) => board.trainings.some((t) => t.id === id)),
  );
  const done = () => {
    void client.invalidateQueries({ queryKey: ["promotions", workspaceId] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () =>
      saveFn({
        data: {
          id: workspaceId,
          ...(start.id ? { ruleId: start.id } : {}),
          name,
          from_rank: from || null,
          to_rank: to || null,
          weeks: Number(weeks),
          clean_days: Number(clean),
          training_ids: needs,
          min_attended: Number(attended),
        },
      }),
    onSuccess: done,
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: () => removeFn({ data: { id: workspaceId, ruleId: start.id! } }),
    onSuccess: done,
    onError: (e) => toast.error(e.message),
  });
  const ranks = (none: string, now: string) => [
    { value: "", label: none },
    ...[...new Set([...board.ranks, ...(now ? [now] : [])])].map((r) => ({ value: r, label: r })),
  ];
  return (
    <Modal open onClose={onClose} title={start.id ? "Change rule" : "New rule"}>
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
            placeholder="Trial to Staff"
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="form-row">
          <Field label="From rank" block>
            <Select
              label="From rank"
              value={from}
              onChange={setFrom}
              options={ranks("Any rank", from)}
            />
          </Field>
          <Field label="To rank" block>
            <Select label="To rank" value={to} onChange={setTo} options={ranks("Not set", to)} />
          </Field>
        </div>
        <div className="form-row">
          <Field
            label="Weeks over the goal"
            {...(board.quota <= 0 && Number(weeks) > 0
              ? { hint: "Set a weekly goal in Workspace basics first." }
              : {})}
            block
          >
            <Select
              label="Weeks over the goal"
              value={weeks}
              onChange={setWeeks}
              searchable={false}
              options={numbers([0, 1, 2, 3, 4, 6, 8, 12], "Doesn't matter", (n) =>
                n === 1 ? "1 week" : `${n} weeks in a row`,
              )}
            />
          </Field>
          <Field label="No warnings for" block>
            <Select
              label="No warnings for"
              value={clean}
              onChange={setClean}
              searchable={false}
              options={numbers([0, 14, 30, 60, 90, 180], "Doesn't matter", (n) => `${n} days`)}
            />
          </Field>
        </div>
        <Field label="Sessions attended in 90 days" block>
          <Select
            label="Sessions attended in 90 days"
            value={attended}
            onChange={setAttended}
            searchable={false}
            options={numbers([0, 1, 3, 5, 10, 20], "Doesn't matter", (n) => `At least ${n}`)}
          />
        </Field>
        {board.trainings.length > 0 && (
          <Field label="Trainings they passed" block>
            <div className="pick-checks">
              {board.trainings.map((t) => (
                <Checkbox
                  key={t.id}
                  label={t.name}
                  checked={needs.includes(t.id)}
                  onChange={(on) =>
                    setNeeds((all) => (on ? [...all, t.id] : all.filter((x) => x !== t.id)))
                  }
                />
              ))}
            </div>
          </Field>
        )}
        <div className="form-actions">
          {start.id && (
            <button
              type="button"
              className="btn btn-ghost bad"
              onClick={() =>
                void confirmed(`Delete ${start.name}?`, {
                  confirmLabel: "Delete",
                  danger: true,
                }).then((ok) => ok && remove.mutate())
              }
            >
              Delete
            </button>
          )}
          <button className="btn btn-light" disabled={save.isPending}>
            Save rule
          </button>
        </div>
      </form>
    </Modal>
  );
}
