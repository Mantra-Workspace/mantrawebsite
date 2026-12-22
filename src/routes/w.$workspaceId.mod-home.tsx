import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ImageUp, LayoutDashboard, ListChecks, Paperclip, Scale, Terminal } from "lucide-react";
import { ErrorNote, timeAgo } from "@/components/mantra/ui";
import {
  ActionPill,
  Face,
  ModHero,
  Panel,
  StatusPill,
  Todo,
  ViewAll,
  useRobloxHeads,
  ListSkeleton,
} from "@/components/mantra/mod-kit";
import { useDisplayName } from "@/components/mantra/user-menu";
import { moderationOverview, moderationSummary } from "@/lib/mantra/moderation.functions";
import { useWorkspace } from "@/lib/mantra/hooks";

// The moderation portal's front page: what's waiting on you, then the latest punishments.

export const Route = createFileRoute("/w/$workspaceId/mod-home")({
  head: () => ({
    meta: [{ title: "Mantra Moderation home" }, { name: "robots", content: "noindex" }],
  }),
  component: ModHome,
});

function ModHome() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const { name } = useDisplayName();
  const loadSummary = useServerFn(moderationSummary);
  const loadOverview = useServerFn(moderationOverview);
  const allowed = !!ws && (ws.my_perms.moderation || ws.my_perms.review);
  const summary = useQuery({
    queryKey: ["mod-summary", workspaceId],
    queryFn: () => loadSummary({ data: { id: workspaceId } }),
    enabled: !!ws,
  });
  const overview = useQuery({
    queryKey: ["mod-overview", workspaceId],
    queryFn: () => loadOverview({ data: { id: workspaceId } }),
    enabled: allowed,
    refetchInterval: 60000,
  });
  const heads = useRobloxHeads((overview.data?.recent ?? []).map((r) => r.target_user_id));
  const navigate = useNavigate();
  if (!ws) return null;
  const go = (to: string) =>
    void navigate({
      to: `/w/$workspaceId/${to}` as "/w/$workspaceId",
      params: { workspaceId },
    });

  const canReview = ws.my_perms.review;
  const canModerate = ws.my_perms.moderation;
  const s = summary.data;
  const t = overview.data?.totals;
  const firstName = name.split(/\s+/)[0] ?? name;

  return (
    <div className="page mp-page">
      <ModHero
        icon={LayoutDashboard}
        eyebrow="Moderation portal"
        title={`Hi, ${firstName}`}
        text={
          canReview ? "Here's what needs a decision." : "Here's what still needs your evidence."
        }
      />

      {summary.error ? (
        <ErrorNote error={summary.error} />
      ) : (
        <Todo
          clear="Nothing needs evidence or a decision right now."
          items={[
            ...(canReview
              ? [
                  {
                    key: "review",
                    icon: ListChecks,
                    label: "Punishments to review",
                    text: "Approve to keep, decline to undo",
                    value: s?.pendingReview,
                    onPick: () => go("review"),
                  },
                  {
                    key: "appeals",
                    icon: Scale,
                    label: "Appeals to answer",
                    text: "Players asking for a second look",
                    value: s?.pendingAppeals,
                    onPick: () => go("appeals"),
                  },
                ]
              : []),
            {
              key: "mine",
              icon: ImageUp,
              label: "Your punishments missing evidence",
              text: "Add a screenshot or clip",
              value: s?.needsEvidence,
              onPick: () => go("my-actions"),
            },
          ]}
        />
      )}

      {allowed &&
        (overview.error ? (
          <ErrorNote error={overview.error} />
        ) : (
          <Panel
            title="Latest punishments"
            sub={t ? `${t.lastWeek} this week, ${t.all} in total.` : undefined}
            tools={
              <ViewAll
                workspaceId={workspaceId}
                to={canModerate ? "adonis" : "my-actions"}
                label={canModerate ? "Full log" : "My actions"}
              />
            }
          >
            {!overview.data ? (
              <ListSkeleton />
            ) : !overview.data.recent.length ? (
              <div className="mp-empty">
                <span className="mp-icon tone-grey">
                  <Terminal size={16} />
                </span>
                <strong>Nothing logged yet</strong>
                <p>When someone bans, kicks or mutes with Adonis in your game, it shows up here.</p>
              </div>
            ) : (
              <ul className="mp-rows">
                {overview.data.recent.map((r) => (
                  <li key={r.id} className="mp-row">
                    <Face
                      src={r.target_user_id ? heads[r.target_user_id] : null}
                      name={r.target_username}
                    />
                    <div className="mp-row-main">
                      <div className="mp-row-title">
                        <strong>{r.target_username ?? "Unknown player"}</strong>
                        <ActionPill command={r.command} />
                        {r.review_status !== "none" && <StatusPill status={r.review_status} />}
                      </div>
                      {r.args && <p className="mp-row-text">{r.args}</p>}
                      <small className="mp-meta">
                        <span>by {r.roblox_username}</span>
                        {r.evidenceCount > 0 && (
                          <span>
                            <Paperclip size={12} /> Evidence attached
                          </span>
                        )}
                      </small>
                    </div>
                    <small className="mp-row-time" title={new Date(r.created_at).toLocaleString()}>
                      {timeAgo(r.created_at)}
                    </small>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ))}
    </div>
  );
}
