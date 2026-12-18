import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Check, Copy, Lock, Scale, X } from "lucide-react";
import { toast } from "sonner";
import { Empty, ErrorNote, PageHeader, Spinner, timeAgo } from "@/components/mantra/ui";
import { asked } from "@/components/mantra/blocks";
import { decideAppeal, listAppeals, type AppealRow } from "@/lib/mantra/moderation.functions";
import { useWorkspace } from "@/lib/mantra/hooks";

// Players asking for a punishment to be undone. Accepting undoes it, declining keeps it.

export const Route = createFileRoute("/w/$workspaceId/appeals")({
  head: () => ({
    meta: [{ title: "Appeals | Mantra" }, { name: "robots", content: "noindex" }],
  }),
  component: AppealsPage,
});

type Tab = "pending" | "accepted" | "declined" | "all";

function AppealsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const [tab, setTab] = useState<Tab>("pending");
  const load = useServerFn(listAppeals);
  const allowedRank = !!ws?.my_perms.review;
  const q = useQuery({
    queryKey: ["appeals", workspaceId, tab],
    queryFn: () => load({ data: { id: workspaceId, status: tab } }),
    enabled: allowedRank,
    refetchInterval: 30000,
  });
  const [copied, setCopied] = useState(false);
  if (!ws) return null;
  const link = typeof window === "undefined" ? "/appeal" : `${window.location.origin}/appeal`;
  return (
    <div className="page">
      <PageHeader
        eyebrow="Appeal management"
        title="Appeals"
        text="Players who think a punishment was wrong can ask for it to be undone. Read their side next to the original action, then decide."
        actions={
          <button
            className="btn btn-outline"
            onClick={async () => {
              await navigator.clipboard.writeText(link);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? <Check size={15} /> : <Copy size={15} />} Copy appeal link
          </button>
        }
      />
      {!allowedRank ? (
        <div className="note note-info">
          <strong>Only reviewers can see this</strong>
          <span>
            An admin can give your rank the "Review punishments" permission in Settings, Roles &amp;
            access.
          </span>
        </div>
      ) : q.data && !q.data.allowed ? (
        <div className="pro-note">
          <strong>
            <Lock size={14} /> Appeals are part of Pro.
          </strong>
          <span>
            Punished players sign in with Roblox and Discord and appeal right from Mantra, even if
            they aren't in your workspace.
          </span>
          <Link to="/pricing" className="btn btn-light btn-sm">
            See Pro
          </Link>
        </div>
      ) : (
        <>
          <p className="field-hint">
            Share <code>{link}</code> with your players (in your game's description or Discord).
            Signing in there shows them every action against them and lets them appeal.
          </p>
          <div className="segmented" role="tablist">
            {(
              [
                ["pending", "Waiting"],
                ["accepted", "Accepted"],
                ["declined", "Declined"],
                ["all", "All"],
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
          {q.error ? (
            <ErrorNote error={q.error} />
          ) : !q.data ? (
            <Spinner />
          ) : !q.data.appeals.length ? (
            <Empty
              icon={<Scale size={22} />}
              title={tab === "pending" ? "No appeals waiting" : "Nothing here yet"}
              text="When a player appeals a ban, mute or Discord case, it shows up here."
            />
          ) : (
            <div className="punish-list">
              {q.data.appeals.map((a) => (
                <AppealCard key={a.id} workspaceId={workspaceId} a={a} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function AppealCard({ workspaceId, a }: { workspaceId: string; a: AppealRow }) {
  const decide = useServerFn(decideAppeal);
  const client = useQueryClient();
  const run = useMutation({
    mutationFn: (v: { decision: "accept" | "decline"; note?: string }) =>
      decide({ data: { id: workspaceId, appealId: a.id, ...v } }),
    onSuccess: (r) => {
      toast.success(r.message);
      void client.invalidateQueries({ queryKey: ["appeals", workspaceId] });
      void client.invalidateQueries({ queryKey: ["mod-summary", workspaceId] });
    },
    onError: (e) => toast.error(e.message),
  });
  const act = a.action;
  const what =
    act?.source === "game"
      ? `:${act.log.command}${act.log.args ? ` ${act.log.args}` : ""}`
      : act?.source === "discord"
        ? `Discord ${act.modCase.kind}, case #${act.modCase.number}`
        : "An action that was deleted";
  const by =
    act?.source === "game"
      ? act.log.roblox_username
      : act?.source === "discord"
        ? (act.modCase.moderator_name ?? "a moderator")
        : null;
  const evidence = act?.source === "game" ? (act.log.evidence ?? []) : [];
  return (
    <article className={`card punish-card is-${a.status}`}>
      <div className="punish-head">
        <span className="punish-avatar">{(a.roblox_username ?? "?").slice(0, 1)}</span>
        <div className="list-grow">
          <div className="punish-title">
            <strong>{a.roblox_username ?? "Unknown player"}</strong>
            <span
              className={`chip ${a.status === "pending" ? "chip-pending" : a.status === "accepted" ? "chip-active" : "chip-denied"}`}
            >
              {a.status === "pending"
                ? "Waiting"
                : a.status === "accepted"
                  ? "Accepted"
                  : "Declined"}
            </span>
          </div>
          <small className="muted">
            {a.roblox_user_id ? `Roblox ${a.roblox_user_id}` : ""}
            {a.discord_id ? `${a.roblox_user_id ? ", " : ""}Discord ${a.discord_id}` : ""}
          </small>
        </div>
        <small className="muted" title={new Date(a.created_at).toLocaleString()}>
          {timeAgo(a.created_at)}
        </small>
      </div>
      <div className="appeal-action">
        <span className="side-label">The action</span>
        <code>{what}</code>
        {by && <small className="muted">by {by}</small>}
        {act?.source === "discord" && <p>{act.modCase.reason}</p>}
        {evidence.length > 0 && (
          <div className="evidence-grid">
            {evidence.map((e, i) => (
              <a key={i} href={e.url} target="_blank" rel="noreferrer" className="evidence-link">
                {e.name}
              </a>
            ))}
          </div>
        )}
      </div>
      <div className="appeal-reason">
        <span className="side-label">Their appeal</span>
        <p>{a.reason}</p>
      </div>
      {a.status !== "pending" ? (
        <div className="punish-outcome">
          <span>
            {a.status === "accepted" ? "Accepted" : "Declined"} by{" "}
            <strong>{a.decided_by_name ?? "a reviewer"}</strong>
            {a.decided_at ? `, ${timeAgo(a.decided_at)}` : ""}
            {a.decision_note ? `: "${a.decision_note}"` : ""}
          </span>
        </div>
      ) : (
        <div className="punish-actions">
          <button
            className="btn btn-outline btn-sm"
            disabled={run.isPending}
            onClick={() =>
              void asked("Decline this appeal?", {
                body: "The original action stays. They'll see your note.",
                confirmLabel: "Decline appeal",
                input: { placeholder: "Note for them (optional)", multiline: true, maxLength: 500 },
              }).then((note) => note !== null && run.mutate({ decision: "decline", note }))
            }
          >
            <X size={14} /> Decline
          </button>
          <button
            className="btn btn-light btn-sm"
            disabled={run.isPending}
            onClick={() =>
              void asked("Accept this appeal?", {
                body: "The action is undone (unbanned, unmuted or timeout lifted). They'll see your note.",
                confirmLabel: "Accept and undo",
                input: { placeholder: "Note for them (optional)", multiline: true, maxLength: 500 },
              }).then((note) => note !== null && run.mutate({ decision: "accept", note }))
            }
          >
            <Check size={14} /> Accept and undo
          </button>
        </div>
      )}
    </article>
  );
}
