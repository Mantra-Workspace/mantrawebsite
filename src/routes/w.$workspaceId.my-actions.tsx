import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Gavel } from "lucide-react";
import { Empty, ErrorNote, PageHeader, Spinner } from "@/components/mantra/ui";
import { PunishmentCard, REVIEW_LABEL } from "@/components/mantra/punishment-card";
import { listMyActions } from "@/lib/mantra/moderation.functions";
import { useWorkspace } from "@/lib/mantra/hooks";
import type { ReviewStatus } from "@/lib/mantra/types";

// Punishments you gave in the game: add the evidence, then see what leadership decided.

export const Route = createFileRoute("/w/$workspaceId/my-actions")({
  head: () => ({
    meta: [{ title: "My actions | Mantra" }, { name: "robots", content: "noindex" }],
  }),
  component: MyActionsPage,
});

type Filter = "all" | Exclude<ReviewStatus, "none">;

function MyActionsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const load = useServerFn(listMyActions);
  const [filter, setFilter] = useState<Filter>("all");
  const q = useQuery({
    queryKey: ["my-actions", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  if (!ws) return null;
  const all = q.data?.actions ?? [];
  const count = (s: Filter) =>
    s === "all" ? all.length : all.filter((a) => a.review_status === s).length;
  const shown = filter === "all" ? all : all.filter((a) => a.review_status === filter);

  return (
    <div className="page">
      <PageHeader
        eyebrow="My moderation work"
        title="My actions"
        text="Punishments you gave in the game. Add a screenshot or clip to each one so a reviewer can approve it. Declined ones are undone in the game."
      />
      <div className="stat-grid">
        {(["needs_evidence", "pending", "approved", "declined"] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={`stat ${filter === s ? "is-active" : ""}`}
            onClick={() => setFilter(filter === s ? "all" : s)}
          >
            <span className="stat-label">{REVIEW_LABEL[s][0]}</span>
            <strong>{q.data ? count(s) : "–"}</strong>
          </button>
        ))}
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !q.data.linked ? (
        <div className="note note-info">
          <strong>Link your Roblox account</strong>
          <span>We match your in-game commands to you by your Roblox account.</span>
        </div>
      ) : !shown.length ? (
        <Empty
          icon={<Gavel size={22} />}
          title={
            filter === "all"
              ? "No punishments yet"
              : `Nothing ${REVIEW_LABEL[filter as Exclude<ReviewStatus, "none">][0].toLowerCase()}`
          }
          text="When you ban, kick or mute someone with Adonis in the game, it shows up here for you to add evidence."
        />
      ) : (
        <div className="punish-list">
          {shown.map((log) => (
            <PunishmentCard
              key={log.id}
              workspaceId={workspaceId}
              log={log}
              canEdit
              canReview={false}
              invalidate={[
                ["my-actions", workspaceId],
                ["mod-summary", workspaceId],
              ]}
            />
          ))}
        </div>
      )}
    </div>
  );
}
