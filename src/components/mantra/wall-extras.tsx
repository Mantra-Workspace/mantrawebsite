import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar, Field, Modal, Spinner, Toggle } from "./ui";
import { Select } from "./controls";
import type { WallPost } from "@/lib/mantra/types";
import {
  createPoll,
  pickStaffOfWeek,
  pollResults,
  setStaffOfWeek,
  staffOfWeek,
  votePoll,
  weekRanking,
  type PollResult,
} from "@/lib/mantra/wall.functions";

// Polls and staff of the week, both shown on the team wall.

export function usePollResults(id: string, enabled: boolean) {
  const load = useServerFn(pollResults);
  return useQuery({
    queryKey: ["polls", id],
    queryFn: () => load({ data: { id } }),
    enabled,
    refetchInterval: 15000,
  });
}

export function PollForm({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const client = useQueryClient();
  const create = useServerFn(createPoll);
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [days, setDays] = useState("3");
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const run = useMutation({
    mutationFn: () =>
      create({ data: { id: workspaceId, question, options: filled, days: Number(days) } }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["records", "wall_posts", workspaceId] });
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Modal open onClose={onClose} title="Ask the team">
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate();
        }}
      >
        <Field label="Question">
          <input
            autoFocus
            required
            minLength={3}
            maxLength={300}
            value={question}
            placeholder="When should we hold the next training?"
            onChange={(e) => setQuestion(e.target.value)}
          />
        </Field>
        <Field label="Answers" block>
          <div className="poll-answers">
            {options.map((o, i) => (
              <div key={i}>
                <input
                  value={o}
                  maxLength={80}
                  aria-label={`Answer ${i + 1}`}
                  placeholder={["Friday evening", "Saturday afternoon"][i] ?? "Another answer"}
                  onChange={(e) =>
                    setOptions(options.map((x, j) => (j === i ? e.target.value : x)))
                  }
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Remove answer ${i + 1}`}
                    onClick={() => setOptions(options.filter((_, j) => j !== i))}
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            ))}
            {options.length < 10 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setOptions([...options, ""])}
              >
                <Plus size={14} /> Add an answer
              </button>
            )}
          </div>
        </Field>
        <Field label="Open for" block>
          <Select
            label="Open for"
            value={days}
            onChange={setDays}
            searchable={false}
            options={[
              { value: "1", label: "1 day" },
              { value: "3", label: "3 days" },
              { value: "7", label: "A week" },
              { value: "0", label: "Until it's deleted" },
            ]}
          />
        </Field>
        <div className="form-actions">
          <button
            className="btn btn-light"
            disabled={filled.length < 2 || question.trim().length < 3 || run.isPending}
          >
            Post poll
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function Poll({ post, result }: { post: WallPost; result: PollResult | undefined }) {
  const client = useQueryClient();
  const voteFn = useServerFn(votePoll);
  const key = ["polls", post.workspace_id];
  const vote = useMutation({
    mutationFn: (choice: number | null) =>
      voteFn({ data: { id: post.workspace_id, postId: post.id, choice } }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
    onError: (e) => toast.error(e.message),
  });
  const options = post.poll_options ?? [];
  const total = (result?.counts ?? []).reduce((n, c) => n + (c ?? 0), 0);
  const mine = vote.isPending ? vote.variables : (result?.mine ?? null);
  const closed = !!post.poll_closes_at && Date.parse(post.poll_closes_at) < Date.now();
  return (
    <div className="poll">
      {options.map((o, i) => {
        const n = result?.counts[i] ?? 0;
        const pct = total ? Math.round((n / total) * 100) : 0;
        return (
          <button
            key={i}
            type="button"
            className={mine === i ? "is-mine" : ""}
            aria-pressed={mine === i}
            disabled={closed || vote.isPending}
            onClick={() => vote.mutate(mine === i ? null : i)}
          >
            <span className="poll-fill" style={{ width: `${pct}%` }} />
            <span className="poll-label">{o}</span>
            <span className="poll-pct">{pct}%</span>
          </button>
        );
      })}
      <small className="muted">
        {total} {total === 1 ? "vote" : "votes"}
        {closed
          ? ", closed"
          : post.poll_closes_at
            ? `, open until ${new Date(post.poll_closes_at).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`
            : ""}
        . Nobody sees who picked what.
      </small>
    </div>
  );
}

export function StaffOfWeek({ workspaceId, admin }: { workspaceId: string; admin: boolean }) {
  const client = useQueryClient();
  const load = useServerFn(staffOfWeek);
  const switchFn = useServerFn(setStaffOfWeek);
  const key = ["staff-week", workspaceId];
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const r = await load({ data: { id: workspaceId } });
      // Opening the wall can be what posts the winner.
      void client.invalidateQueries({ queryKey: ["records", "wall_posts", workspaceId] });
      return r;
    },
    retry: false,
    staleTime: 300000,
  });
  const [picking, setPicking] = useState(false);
  const turn = useMutation({
    mutationFn: (enabled: boolean) => switchFn({ data: { id: workspaceId, enabled } }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
    onError: (e) => toast.error(e.message),
  });
  const s = q.data;
  if (!s || (!admin && !s.winner)) return null;
  return (
    <section className="card week-card">
      {s.winner && <Avatar name={s.winner.name} src={s.avatar} size={56} />}
      <div className="list-grow">
        <small>Staff of the week</small>
        <strong>{s.winner?.name ?? (s.enabled ? "Nobody yet" : "Off")}</strong>
        <p>
          {s.winner
            ? s.winner.note ||
              (s.winner.points > 0
                ? `${s.winner.points.toLocaleString("en-US")} points last week`
                : "Picked by an admin")
            : s.enabled
              ? "Nobody had points last week. You can still pick someone."
              : "Every Monday, the person with the most points is posted here and in Discord."}
        </p>
      </div>
      {admin && (
        <div className="week-tools">
          {s.enabled && (
            <button className="btn btn-outline btn-sm" onClick={() => setPicking(true)}>
              {s.winner ? "Pick someone else" : "Pick someone"}
            </button>
          )}
          <Toggle
            label="Staff of the week"
            checked={s.enabled}
            disabled={turn.isPending}
            onChange={(on) => turn.mutate(on)}
          />
        </div>
      )}
      {picking && <PickWinner workspaceId={workspaceId} onClose={() => setPicking(false)} />}
    </section>
  );
}

function PickWinner({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const client = useQueryClient();
  const load = useServerFn(weekRanking);
  const pickFn = useServerFn(pickStaffOfWeek);
  const q = useQuery({
    queryKey: ["week-ranking", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  const [person, setPerson] = useState<string>("");
  const [note, setNote] = useState("");
  const run = useMutation({
    mutationFn: () => pickFn({ data: { id: workspaceId, person, note } }),
    onSuccess: (r) => {
      toast.success(
        r.discord ? "Posted on the wall, and on its way to Discord." : "Posted on the wall.",
      );
      void client.invalidateQueries({ queryKey: ["staff-week", workspaceId] });
      void client.invalidateQueries({ queryKey: ["records", "wall_posts", workspaceId] });
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <Modal open onClose={onClose} title="Staff of the week">
      {q.isPending ? (
        <Spinner />
      ) : (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            run.mutate();
          }}
        >
          <Field label="Who?" block>
            <Select
              label="Who?"
              value={person}
              placeholder="Pick a person"
              onChange={setPerson}
              options={(q.data ?? []).map((r) => ({
                value: r.key,
                label: r.name,
                hint: `${r.points.toLocaleString("en-US")} points last week`,
              }))}
            />
          </Field>
          <Field label="Why? (optional)" hint="Shown under their name.">
            <input
              value={note}
              maxLength={300}
              placeholder="Ran every training this week"
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <div className="form-actions">
            <button className="btn btn-light" disabled={!person || run.isPending}>
              Post it
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
