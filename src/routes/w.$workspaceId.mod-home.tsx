import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  LayoutDashboard,
  Paperclip,
  Scale,
  ShieldCheck,
  Terminal,
  Upload,
  UserSearch,
  XCircle,
} from "lucide-react";
import { ErrorNote, Spinner, timeAgo } from "@/components/mantra/ui";
import {
  ActionPill,
  Initial,
  ModHero,
  Notice,
  Panel,
  QuickLink,
  StatRow,
  StatusPill,
  ViewAll,
} from "@/components/mantra/mod-kit";
import { LinkedAvatar, useDisplayName } from "@/components/mantra/user-menu";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { moderationOverview, moderationSummary } from "@/lib/mantra/moderation.functions";
import { useWorkspace } from "@/lib/mantra/hooks";

// The moderation portal's front page: what's waiting on you, how the team is doing,
// and a shortcut to every moderation page.

export const Route = createFileRoute("/w/$workspaceId/mod-home")({
  head: () => ({
    meta: [{ title: "Moderation home | Mantra" }, { name: "robots", content: "noindex" }],
  }),
  component: ModHome,
});

function ModHome() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const { name } = useDisplayName();
  const { user } = useMantraAuth();
  const handle = String(user?.user_metadata?.["preferred_username"] ?? name);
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
  if (!ws) return null;

  const canReview = ws.my_perms.review;
  const canModerate = ws.my_perms.moderation;
  const s = summary.data;
  const t = overview.data?.totals;
  const waiting =
    (s?.needsEvidence ?? 0) + (canReview ? (s?.pendingReview ?? 0) + (s?.pendingAppeals ?? 0) : 0);
  const roleText = canReview ? "Reviewer" : "Moderator";
  const firstName = name.split(/\s+/)[0] ?? name;

  return (
    <div className="page mp-page">
      <ModHero
        icon={LayoutDashboard}
        eyebrow="Moderation home"
        lead={
          <span className="mp-handle">
            <LinkedAvatar name={name} size={32} />@{handle}
          </span>
        }
        title={`Welcome back, ${firstName}.`}
        text={
          canReview
            ? "Punishments waiting for a decision, appeals to answer, and what the team logged lately. Everything you need is one click away."
            : "Punishments you gave that still need evidence, and what the team logged lately. Add your evidence so a reviewer can sign it off."
        }
        actions={
          <>
            <Link
              to={canReview ? "/w/$workspaceId/review" : "/w/$workspaceId/my-actions"}
              params={{ workspaceId }}
              className="mp-btn is-primary"
            >
              {canReview ? "Open the review queue" : "Add my evidence"} <ArrowRight size={15} />
            </Link>
            <span className="mp-pill tone-grey">{roleText}</span>
          </>
        }
        aside={
          <div className="mp-todo">
            <div className="mp-todo-head">
              <div>
                <small>On your plate</small>
                <strong>{ws.name}</strong>
              </div>
              <span className="mp-icon tone-green">
                <Activity size={16} />
              </span>
            </div>
            <div className="mp-todo-grid">
              {canReview && (
                <TodoTile
                  workspaceId={workspaceId}
                  to="review"
                  value={s?.pendingReview}
                  label="Ready to review"
                  tone="amber"
                />
              )}
              {canReview && (
                <TodoTile
                  workspaceId={workspaceId}
                  to="appeals"
                  value={s?.pendingAppeals}
                  label="Appeals waiting"
                  tone="blue"
                />
              )}
              <TodoTile
                workspaceId={workspaceId}
                to="my-actions"
                value={s?.needsEvidence}
                label="Missing my evidence"
                tone="green"
              />
            </div>
          </div>
        }
      />

      {s &&
        (waiting === 0 ? (
          <Notice
            tone="green"
            icon={CheckCircle2}
            title="You're all caught up"
            text={
              canReview
                ? "None of your punishments need evidence, and nothing is waiting for a decision."
                : "Every punishment you gave has its evidence. Nice work."
            }
          />
        ) : (
          <Notice
            tone="amber"
            icon={Clock}
            title={`${waiting} ${waiting === 1 ? "thing needs" : "things need"} you`}
            text={[
              s.needsEvidence ? `${s.needsEvidence} missing your evidence` : null,
              canReview && s.pendingReview ? `${s.pendingReview} ready to review` : null,
              canReview && s.pendingAppeals ? `${s.pendingAppeals} appeals to answer` : null,
            ]
              .filter(Boolean)
              .join(", ")}
            action={
              <Link
                to={
                  s.needsEvidence || !canReview
                    ? "/w/$workspaceId/my-actions"
                    : s.pendingReview
                      ? "/w/$workspaceId/review"
                      : "/w/$workspaceId/appeals"
                }
                params={{ workspaceId }}
                className="mp-btn is-ghost"
              >
                Start <ArrowRight size={14} />
              </Link>
            }
          />
        ))}

      {!allowed ? null : overview.error ? (
        <ErrorNote error={overview.error} />
      ) : (
        <Panel title="At a glance" sub={`Every in-game punishment logged in ${ws.name}.`}>
          <StatRow
            items={[
              {
                key: "all",
                icon: Activity,
                tone: "green",
                value: t?.all,
                label: "All punishments",
                sub: t ? `${t.lastWeek} in the last 7 days` : "Loading",
              },
              {
                key: "open",
                icon: Clock,
                tone: "amber",
                value: t ? t.needsEvidence + t.pending : null,
                label: "Still open",
                sub: "Waiting on evidence or a decision",
              },
              {
                key: "approved",
                icon: CheckCircle2,
                tone: "green",
                value: t?.approved,
                label: "Approved",
                sub: "Kept after review",
              },
              {
                key: "declined",
                icon: XCircle,
                tone: "red",
                value: t?.declined,
                label: "Declined",
                sub: "Undone after review",
              },
            ]}
          />
        </Panel>
      )}

      <div className="mp-split">
        {allowed && (
          <Panel
            title="Latest punishments"
            sub="The newest actions from your game, by anyone on the team."
            tools={
              <ViewAll
                workspaceId={workspaceId}
                to={canModerate ? "adonis" : "my-actions"}
                label={canModerate ? "Full log" : "My actions"}
              />
            }
          >
            {!overview.data ? (
              <Spinner />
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
                    <Initial name={r.target_username} />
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
        )}

        <div className="mp-stack">
          <Panel title="Shortcuts" sub="The pages your rank can open.">
            <div className="mp-quick-list">
              <QuickLink
                workspaceId={workspaceId}
                to="my-actions"
                icon={Upload}
                title="My actions"
                text="Your punishments, and the evidence they still need."
                badge={s?.needsEvidence}
              />
              {canReview && (
                <QuickLink
                  workspaceId={workspaceId}
                  to="review"
                  icon={ClipboardCheck}
                  title="Review queue"
                  text="Approve to keep a punishment, decline to undo it."
                  badge={s?.pendingReview}
                />
              )}
              {canReview && (
                <QuickLink
                  workspaceId={workspaceId}
                  to="appeals"
                  icon={Scale}
                  title="Appeals"
                  text="Players asking for a second look."
                  badge={s?.pendingAppeals}
                />
              )}
              {canModerate && (
                <QuickLink
                  workspaceId={workspaceId}
                  to="players"
                  icon={UserSearch}
                  title="Player history"
                  text="Everything that happened to one player."
                />
              )}
            </div>
          </Panel>
          <Panel title="Your access" sub="What you can do in this portal.">
            <dl className="mp-facts">
              <div>
                <dt>Workspace role</dt>
                <dd>{ws.my_role.replace(/^./, (c) => c.toUpperCase())}</dd>
              </div>
              <div>
                <dt>Review punishments</dt>
                <dd>{canReview ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt>Discord cases and player lookups</dt>
                <dd>{canModerate ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt>In-game logging</dt>
                <dd>{ws.adonis_enabled ? "On" : "Off"}</dd>
              </div>
            </dl>
            {!canReview && (
              <p className="mp-foot-note">
                <ShieldCheck size={13} /> Need more? An admin can change what your rank can do in
                Settings, Who can do what.
              </p>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function TodoTile({
  workspaceId,
  to,
  value,
  label,
  tone,
}: {
  workspaceId: string;
  to: string;
  value: number | undefined;
  label: string;
  tone: "green" | "amber" | "blue";
}) {
  return (
    <Link
      to={`/w/$workspaceId/${to}` as "/w/$workspaceId"}
      params={{ workspaceId }}
      className={`mp-todo-tile tone-${tone}`}
    >
      <strong>{value ?? "–"}</strong>
      <small>{label}</small>
    </Link>
  );
}
