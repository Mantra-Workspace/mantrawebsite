import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Gamepad2, MessageSquare, Trophy } from "lucide-react";
import {
  Empty,
  ErrorNote,
  formatMinutes,
  PageHeader,
  Spinner,
  timeAgo,
} from "@/components/mantra/ui";
import { activitySummary } from "@/lib/mantra/api.functions";
import { useWorkspace } from "@/lib/mantra/hooks";
import {
  formatPoints,
  POINTS_PER_MESSAGE,
  POINTS_PER_MINUTE,
  QUOTA_MODES,
} from "@/lib/mantra/points";

export const Route = createFileRoute("/w/$workspaceId/activity")({
  head: () => ({ meta: [{ title: "Activity | Mantra" }, { name: "robots", content: "noindex" }] }),
  component: ActivityPage,
});

function ActivityPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const [days, setDays] = useState(7);
  const load = useServerFn(activitySummary);
  const q = useQuery({
    queryKey: ["activity", workspaceId, days],
    queryFn: () => load({ data: { id: workspaceId, days } }),
  });
  const mode = q.data?.mode ?? ws?.quota_mode ?? "game";
  const showGame = mode !== "discord";
  const showMessages = mode !== "game";
  const max = Math.max(1, ...(q.data?.daily.map((d) => d.points) ?? [1]));
  const quota = Math.round(((ws?.quota_points ?? 0) * days) / 7);
  const modeLabel = QUOTA_MODES.find((m) => m.value === mode)?.label ?? "Gameplay";
  const empty = q.data && !q.data.people.length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Activity"
        title="Activity points"
        text={`Counting: ${modeLabel.toLowerCase()}. A minute in game is ${POINTS_PER_MINUTE} points, and so is a message. Messages count once a minute per person, so spam doesn't add up.`}
        actions={
          <div className="segmented" role="tablist">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                role="tab"
                aria-selected={days === d}
                className={days === d ? "is-active" : ""}
                onClick={() => setDays(d)}
              >
                {d}d
              </button>
            ))}
          </div>
        }
      />
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : q.isPending ? (
        <Spinner />
      ) : empty ? (
        <Empty
          icon={showGame ? <Gamepad2 size={22} /> : <MessageSquare size={22} />}
          title="No activity yet"
          text={
            mode === "discord"
              ? "Points show up here once your staff chat in your Discord server. The bot needs to be in the server."
              : "Add the activity script to your Roblox game to start tracking time. You can also count Discord messages in settings."
          }
          action={
            <Link
              to="/w/$workspaceId/settings"
              params={{ workspaceId }}
              {...(showGame ? { search: { tab: "connections" as const } } : {})}
              className="btn btn-light btn-sm"
            >
              {showGame ? "Set up tracking" : "Quota settings"}
            </Link>
          }
        />
      ) : (
        <>
          <div className="stat-grid">
            <div className="stat">
              <span className="stat-label">
                <Trophy size={15} /> Points
              </span>
              <strong>{formatPoints(q.data.totalPoints)}</strong>
            </div>
            {showGame && (
              <div className="stat">
                <span className="stat-label">
                  <Gamepad2 size={15} /> In game
                </span>
                <strong>{formatMinutes(q.data.totalMinutes)}</strong>
              </div>
            )}
            {showMessages && (
              <div className="stat">
                <span className="stat-label">
                  <MessageSquare size={15} /> Messages
                </span>
                <strong>{formatPoints(q.data.totalMessages)}</strong>
              </div>
            )}
            <div className="stat">
              <span className="stat-label">Met quota</span>
              <strong>
                {q.data.people.filter((p) => p.points >= quota).length}
                <small className="stat-of"> of {q.data.people.length}</small>
              </strong>
            </div>
          </div>

          <section className="card">
            <div className="card-head">
              <h2>Points per day</h2>
              {mode === "both" && (
                <div className="chart-legend">
                  <span>
                    <i className="lg-game" /> Gameplay
                  </span>
                  <span>
                    <i className="lg-msg" /> Messages
                  </span>
                </div>
              )}
            </div>
            <div className="chart" role="img" aria-label="Activity points per day">
              {q.data.daily.map((d) => {
                const game = d.minutes * POINTS_PER_MINUTE;
                const msgs = d.messages * POINTS_PER_MESSAGE;
                return (
                  <div
                    key={d.day}
                    className="chart-col"
                    title={`${d.day}: ${formatPoints(d.points)} points`}
                  >
                    <span className="chart-stack" style={{ height: `${(d.points / max) * 100}%` }}>
                      {msgs > 0 && <span className="chart-bar is-msg" style={{ flexGrow: msgs }} />}
                      {game > 0 && <span className="chart-bar" style={{ flexGrow: game }} />}
                    </span>
                    <small>
                      {new Date(d.day).toLocaleDateString(
                        [],
                        days > 14 ? { day: "numeric" } : { weekday: "short" },
                      )}
                    </small>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="two-col">
            <section className="card">
              <div className="card-head">
                <h2>
                  <Trophy size={16} /> Leaderboard
                </h2>
                {quota > 0 && <span className="muted">Quota {formatPoints(quota)}</span>}
              </div>
              <div className="list">
                {q.data.people.slice(0, 15).map((p, i) => {
                  const pct = quota ? Math.min(100, (p.points / quota) * 100) : 100;
                  return (
                    <div key={p.key} className="list-row">
                      <span className="lb-rank">{i + 1}</span>
                      <div className="list-grow">
                        <strong>{p.roblox_username}</strong>
                        <small>
                          {[
                            showGame && p.minutes ? formatMinutes(p.minutes) + " in game" : null,
                            showMessages && p.messages ? `${p.messages} messages` : null,
                            `last seen ${timeAgo(p.last_seen)}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                        <span className={`quota-bar ${pct >= 100 ? "is-met" : ""}`}>
                          <i style={{ width: `${pct}%` }} />
                        </span>
                      </div>
                      <span className={`chip ${p.points >= quota ? "chip-active" : ""}`}>
                        {formatPoints(p.points)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
            {showGame && (
              <section className="card">
                <div className="card-head">
                  <h2>Recent game sessions</h2>
                </div>
                {q.data.recent.length ? (
                  <div className="list">
                    {q.data.recent.map((r, i) => (
                      <div key={i} className="list-row game-row">
                        <div className="list-grow">
                          <strong>{r.roblox_username}</strong>
                          <small>
                            {new Date(r.started_at).toLocaleString([], {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </small>
                        </div>
                        <span className="muted">
                          {formatMinutes(r.minutes)} · {formatPoints(r.minutes * POINTS_PER_MINUTE)}{" "}
                          pts
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted pad">No game sessions in this period.</p>
                )}
              </section>
            )}
          </div>
        </>
      )}
    </div>
  );
}
