import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { CheckCircle2, ClipboardCheck, Clock, Upload } from "lucide-react";
import { Empty, ErrorNote, PageHeader, Spinner } from "@/components/mantra/ui";
import { PunishmentCard } from "@/components/mantra/punishment-card";
import { listReviewQueue, moderationSummary } from "@/lib/mantra/moderation.functions";
import { useWorkspace } from "@/lib/mantra/hooks";

// Leadership's queue: in-game punishments with evidence, waiting for approve or decline.

export const Route = createFileRoute("/w/$workspaceId/review")({
  head: () => ({
    meta: [{ title: "Review queue | Mantra" }, { name: "robots", content: "noindex" }],
  }),
  component: ReviewPage,
});

type Tab = "pending" | "needs_evidence" | "decided";

function ReviewPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const [tab, setTab] = useState<Tab>("pending");
  const load = useServerFn(listReviewQueue);
  const loadSummary = useServerFn(moderationSummary);
  const allowed = !!ws?.my_perms.review;
  const q = useQuery({
    queryKey: ["review-queue", workspaceId, tab],
    queryFn: () => load({ data: { id: workspaceId, status: tab } }),
    enabled: allowed,
    refetchInterval: 20000,
  });
  const summary = useQuery({
    queryKey: ["mod-summary", workspaceId],
    queryFn: () => loadSummary({ data: { id: workspaceId } }),
    enabled: allowed,
  });
  if (!ws) return null;
  return (
    <div className="page">
      <PageHeader
        eyebrow="Moderation review"
        title="Review queue"
        text="In-game punishments from Adonis. Check the evidence, then approve to keep it or decline to undo it in the game."
      />
      {!allowed ? (
        <div className="note note-info">
          <strong>Only reviewers can see this</strong>
          <span>
            An admin can give your rank the "Review punishments" permission in Settings, Roles &amp;
            access.
          </span>
        </div>
      ) : (
        <>
          {!ws.adonis_enabled && (
            <div className="note note-warn">
              <strong>In-game logging is off</strong>
              <span>
                Turn it on and add the plugin on the{" "}
                <Link to="/w/$workspaceId/adonis" params={{ workspaceId }} className="link">
                  In-game commands
                </Link>{" "}
                page, then punishments show up here.
              </span>
            </div>
          )}
          <div className="segmented" role="tablist">
            {(
              [
                ["pending", "Ready for review", summary.data?.pendingReview, ClipboardCheck],
                ["needs_evidence", "Needs evidence", null, Upload],
                ["decided", "Decided", null, CheckCircle2],
              ] as const
            ).map(([t, label, count, Icon]) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                className={tab === t ? "is-active" : ""}
                onClick={() => setTab(t)}
              >
                <Icon size={14} /> {label}
                {count ? <span className="tab-count">{count}</span> : null}
              </button>
            ))}
          </div>
          {q.error ? (
            <ErrorNote error={q.error} />
          ) : !q.data ? (
            <Spinner />
          ) : !q.data.length ? (
            <Empty
              icon={<Clock size={22} />}
              title={
                tab === "pending"
                  ? "Queue clear"
                  : tab === "needs_evidence"
                    ? "Nothing missing evidence"
                    : "Nothing decided yet"
              }
              text={
                tab === "pending"
                  ? "Nothing is waiting for a decision right now."
                  : tab === "needs_evidence"
                    ? "Every punishment has evidence attached."
                    : "Approved and declined punishments show up here."
              }
            />
          ) : (
            <div className="punish-list">
              {q.data.map((log) => (
                <PunishmentCard
                  key={log.id}
                  workspaceId={workspaceId}
                  log={log}
                  canEdit
                  canReview
                  invalidate={[
                    ["review-queue", workspaceId],
                    ["mod-summary", workspaceId],
                  ]}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
