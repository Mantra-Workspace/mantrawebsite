import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Activity, Gamepad2, Trophy } from "lucide-react";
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

export const Route = createFileRoute("/w/$workspaceId/activity")({ component: ActivityPage });

function ActivityPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const [days, setDays] = useState(7);
  const load = useServerFn(activitySummary);
  const q = useQuery({
    queryKey: ["activity", workspaceId, days],
    queryFn: () => load({ data: { id: workspaceId, days } }),
  });
  const max = Math.max(1, ...(q.data?.daily.map((d) => d.minutes) ?? [1]));
  const quota = ((ws?.activity_quota_minutes ?? 0) * days) / 7;

  return (
    <div className="page">
      <PageHeader
        eyebrow="Activity"
        title="In-game activity"
        text="Time your staff spend in your game, sent by the Mantra activity script."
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
      ) : !q.data.sessions ? (
        <Empty
          icon={<Gamepad2 size={22} />}
          title="No activity yet"
          text="Add the activity script to your Roblox game to start tracking time."
          action={
            <Link
              to="/w/$workspaceId/settings"
              params={{ workspaceId }}
              hash="game"
              className="btn btn-light btn-sm"
            >
              Set up tracking
            </Link>
          }
        />
      ) : (
        <>
          <div className="stat-grid">
            <div className="stat">
              <span className="stat-label">
                <Activity size={15} /> Total time
              </span>
              <strong>{formatMinutes(q.data.totalMinutes)}</strong>
            </div>
            <div className="stat">
              <span className="stat-label">Sessions</span>
              <strong>{q.data.sessions}</strong>
            </div>
            <div className="stat">
              <span className="stat-label">Active staff</span>
              <strong>{q.data.people.length}</strong>
            </div>
            <div className="stat">
              <span className="stat-label">Met quota</span>
              <strong>{q.data.people.filter((p) => p.minutes >= quota).length}</strong>
            </div>
          </div>

          <section className="card">
            <div className="card-head">
              <h2>Daily minutes</h2>
            </div>
            <div className="chart" role="img" aria-label="Minutes of activity per day">
              {q.data.daily.map((d) => (
                <div
                  key={d.day}
                  className="chart-col"
                  title={`${d.day}: ${formatMinutes(d.minutes)}`}
                >
                  <span className="chart-bar" style={{ height: `${(d.minutes / max) * 100}%` }} />
                  <small>
                    {new Date(d.day).toLocaleDateString(
                      [],
                      days > 14 ? { day: "numeric" } : { weekday: "short" },
                    )}
                  </small>
                </div>
              ))}
            </div>
          </section>

          <div className="two-col">
            <section className="card">
              <div className="card-head">
                <h2>
                  <Trophy size={16} /> Leaderboard
                </h2>
              </div>
              <div className="list">
                {q.data.people.slice(0, 15).map((p, i) => (
                  <div key={p.roblox_user_id} className="list-row">
                    <span className="lb-rank">{i + 1}</span>
                    <div className="list-grow">
                      <strong>{p.roblox_username}</strong>
                      <small>
                        {p.sessions} sessions · last seen {timeAgo(p.last_seen)}
                      </small>
                    </div>
                    <span className={`chip ${p.minutes >= quota ? "chip-active" : ""}`}>
                      {formatMinutes(p.minutes)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
            <section className="card">
              <div className="card-head">
                <h2>Recent sessions</h2>
              </div>
              <div className="list">
                {q.data.recent.map((r, i) => (
                  <div key={i} className="list-row">
                    <div className="list-grow">
                      <strong>{r.roblox_username}</strong>
                      <small>
                        {new Date(r.started_at).toLocaleString([], {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </small>
                    </div>
                    <span className="muted">{formatMinutes(r.minutes)}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
