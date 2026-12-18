import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Check,
  Circle,
  Gavel,
  Plane,
  UsersRound,
} from "lucide-react";
import { DateTile, PageHeader, timeAgo } from "@/components/mantra/ui";
import { activitySummary } from "@/lib/mantra/api.functions";
import { formatPoints } from "@/lib/mantra/points";
import { useRecords, useWorkspace } from "@/lib/mantra/hooks";
import type { Notice, Session, StaffAction, StaffMember, WallPost } from "@/lib/mantra/types";

export const Route = createFileRoute("/w/$workspaceId/")({
  head: () => ({
    meta: [
      { title: "Overview · Mantra" },
      { name: "description", content: "Your workspace at a glance." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Overview,
});

function Overview() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const load = useServerFn(activitySummary);
  const activity = useQuery({
    queryKey: ["activity", workspaceId, 7],
    queryFn: () => load({ data: { id: workspaceId, days: 7 } }),
  });
  const staff = useRecords<StaffMember>("staff_members", workspaceId);
  const sessions = useRecords<Session>("sessions", workspaceId);
  const notices = useRecords<Notice>("notices", workspaceId);
  const actions = useRecords<StaffAction>("staff_actions", workspaceId);
  const wall = useRecords<WallPost>("wall_posts", workspaceId);

  const upcoming = (sessions.data ?? [])
    .filter(
      (s) => new Date(s.starts_at).getTime() > Date.now() - 3600000 && s.status !== "cancelled",
    )
    .slice(0, 4);
  const activeStaff = (staff.data ?? []).filter((s) => s.status !== "inactive");
  const pending = (notices.data ?? []).filter((n) => n.status === "pending");
  const quota = ws?.quota_points ?? 0;

  const checklist = [
    { done: !!ws?.roblox_group_id, label: "Link a Roblox group", to: "settings" },
    { done: activeStaff.length > 0, label: "Sync your staff roster", to: "staff" },
    { done: !!ws?.bot_connected_at, label: "Invite the bot and run /setup", to: "bot" },
    {
      done: !!ws?.game_key_hash || ws?.quota_mode === "discord",
      label: "Add activity tracking to your game",
      to: "settings",
      search: { tab: "connections" },
    },
  ];
  const progress = checklist.filter((c) => c.done).length;

  const stats = [
    {
      label: "Staff",
      value: staff.data ? activeStaff.length.toString() : "–",
      icon: UsersRound,
      to: "staff",
    },
    {
      label: "Points, 7 days",
      value: activity.data ? formatPoints(activity.data.totalPoints) : "–",
      icon: Activity,
      to: "activity",
    },
    {
      label: "Upcoming sessions",
      value: sessions.data ? upcoming.length.toString() : "–",
      icon: CalendarDays,
      to: "sessions",
    },
    {
      label: "Pending notices",
      value: notices.data ? pending.length.toString() : "–",
      icon: Plane,
      to: "notices",
    },
  ];

  return (
    <div className="page">
      <PageHeader
        eyebrow={ws?.roblox_group_name ?? "Overview"}
        title={ws?.name ?? "Overview"}
        text={
          ws?.description ??
          "Everything happening in your workspace this week, and what to set up next."
        }
      />

      <div className="stat-grid">
        {stats.map((s, i) => (
          <Link
            key={s.label}
            to={`/w/$workspaceId/${s.to}` as "/w/$workspaceId"}
            params={{ workspaceId }}
            className="stat"
            style={{ animationDelay: `${i * 0.05}s` }}
          >
            <span className="stat-label">
              <s.icon size={15} /> {s.label}
            </span>
            <strong>{s.value}</strong>
          </Link>
        ))}
      </div>

      {progress < checklist.length && (
        <section className="card setup-card">
          <div className="card-head">
            <div>
              <h2>Finish setting up</h2>
              <p>
                {progress} of {checklist.length} done
              </p>
            </div>
            <div className="progress">
              <i style={{ width: `${(progress / checklist.length) * 100}%` }} />
            </div>
          </div>
          <div className="checklist">
            {checklist.map((c) => (
              <Link
                key={c.label}
                to={`/w/$workspaceId/${c.to}` as "/w/$workspaceId"}
                params={{ workspaceId }}
                {...("search" in c ? { search: c.search as never } : {})}
                className={`check-item ${c.done ? "is-done" : ""}`}
              >
                {c.done ? <Check size={15} /> : <Circle size={15} />}
                <span>{c.label}</span>
                {!c.done && <ArrowRight size={14} />}
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <h2>Coming up</h2>
            <Link to="/w/$workspaceId/sessions" params={{ workspaceId }} className="link">
              All sessions <ArrowRight size={13} />
            </Link>
          </div>
          {upcoming.length ? (
            <div className="list">
              {upcoming.map((s) => (
                <div key={s.id} className="list-row">
                  <DateTile iso={s.starts_at} />
                  <div className="list-grow">
                    <strong>{s.title}</strong>
                    <small>
                      {new Date(s.starts_at).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      · {s.host_name ?? "No host yet"}
                    </small>
                  </div>
                  <span className={`chip chip-${s.kind}`}>{s.kind}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">
              Nothing scheduled.{" "}
              <Link to="/w/$workspaceId/sessions" params={{ workspaceId }} className="link">
                Plan a session
              </Link>
            </p>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>Latest on the wall</h2>
            <Link to="/w/$workspaceId/wall" params={{ workspaceId }} className="link">
              Open wall <ArrowRight size={13} />
            </Link>
          </div>
          {wall.data?.length ? (
            <div className="list">
              {wall.data.slice(0, 3).map((p) => (
                <div key={p.id} className="list-row list-top">
                  <div className="list-grow">
                    <strong>{p.author_name}</strong>
                    <p className="clamp">{p.content}</p>
                  </div>
                  <small className="muted">{timeAgo(p.created_at)}</small>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">No posts yet.</p>
          )}
        </section>
      </div>

      {activity.data && activity.data.people.length > 0 && (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>This week</h2>
              <p>
                {quota
                  ? `${activity.data.people.filter((p) => p.points >= quota).length} of ${activity.data.people.length} active people met the ${formatPoints(quota)} point quota`
                  : "Most active people over the last 7 days"}
              </p>
            </div>
            <Link to="/w/$workspaceId/activity" params={{ workspaceId }} className="link">
              Leaderboard <ArrowRight size={13} />
            </Link>
          </div>
          <div className="list">
            {activity.data.people.slice(0, 5).map((p, i) => {
              const pct = quota ? Math.min(100, (p.points / quota) * 100) : 100;
              return (
                <div key={p.key} className="list-row">
                  <span className="lb-rank">{i + 1}</span>
                  <div className="list-grow">
                    <strong>{p.roblox_username}</strong>
                    <span className={`quota-bar ${pct >= 100 ? "is-met" : ""}`}>
                      <i style={{ width: `${pct}%` }} />
                    </span>
                  </div>
                  <span className={`chip ${quota && p.points >= quota ? "chip-active" : ""}`}>
                    {formatPoints(p.points)} pts
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <h2>Recent staff actions</h2>
          <Link to="/w/$workspaceId/actions" params={{ workspaceId }} className="link">
            View log <ArrowRight size={13} />
          </Link>
        </div>
        {actions.data?.length ? (
          <div className="list">
            {actions.data.slice(0, 5).map((a) => (
              <div key={a.id} className="list-row">
                <span className={`action-dot action-${a.kind}`}>
                  <Gavel size={13} />
                </span>
                <div className="list-grow">
                  <strong>{a.target_name}</strong>{" "}
                  <span className="muted">
                    · {a.kind}
                    {a.to_rank ? ` to ${a.to_rank}` : ""}
                  </span>
                  <small>{a.reason}</small>
                </div>
                <small className="muted">{timeAgo(a.created_at)}</small>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No promotions or infractions logged yet.</p>
        )}
      </section>
    </div>
  );
}
