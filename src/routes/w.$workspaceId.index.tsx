import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, Circle } from "lucide-react";
import { MusicCornerCard } from "@/components/mantra/music-corner";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { useDisplayName } from "@/components/mantra/user-menu";
import { QuotaBar } from "@/components/mantra/mod-kit";
import { GettingStartedCard } from "@/components/mantra/onboarding";
import { ComingCard } from "@/components/mantra/coming-up";
import { InGameCard } from "@/components/mantra/in-game";
import { activitySummary } from "@/lib/mantra/api.functions";
import { moderationSummary } from "@/lib/mantra/moderation.functions";
import { formatPoints } from "@/lib/mantra/points";
import { useRecords, useWorkspace } from "@/lib/mantra/hooks";
import type {
  Notice as LeaveNotice,
  Session,
  StaffAction,
  StaffMember,
  WallPost,
} from "@/lib/mantra/types";
export const Route = createFileRoute("/w/$workspaceId/")({
  head: () => ({
    meta: [
      { title: "Mantra Overview" },
      { name: "description", content: "Your workspace at a glance." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Overview,
});

// Kept short on purpose: what needs you, what's next, who's in game, and your week.
// Everything else is one click away in the menu.
function Overview() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const { user } = useMantraAuth();
  const { name } = useDisplayName();
  const load = useServerFn(activitySummary);
  const loadSummary = useServerFn(moderationSummary);
  const activity = useQuery({
    queryKey: ["activity", workspaceId, 7],
    queryFn: () => load({ data: { id: workspaceId, days: 7 } }),
  });
  const summary = useQuery({
    queryKey: ["mod-summary", workspaceId],
    queryFn: () => loadSummary({ data: { id: workspaceId } }),
  });
  const staff = useRecords<StaffMember>("staff_members", workspaceId);
  const notices = useRecords<LeaveNotice>("notices", workspaceId);

  if (!ws) return null;

  const s = summary.data;
  const leave = ws.my_perms.leave_review
    ? (notices.data ?? []).filter((n) => n.status === "pending").length
    : 0;
  const one = (n: number, a: string, b: string) => (n === 1 ? a : b);
  const needs = [
    { n: s?.myTasks ?? 0, one: "task for you to do", many: "tasks for you to do", to: "tasks" },
    {
      n: s?.needsEvidence ?? 0,
      one: "punishment of yours needs evidence",
      many: "punishments of yours need evidence",
      to: "my-actions",
    },
    { n: s?.tasksToCheck ?? 0, one: "task to check", many: "tasks to check", to: "tasks" },
    { n: leave, one: "leave request to answer", many: "leave requests to answer", to: "notices" },
    {
      n: s?.pendingReview ?? 0,
      one: "punishment to review",
      many: "punishments to review",
      to: "review",
    },
    {
      n: s?.pendingAppeals ?? 0,
      one: "appeal to decide",
      many: "appeals to decide",
      to: "appeals",
    },
  ].filter((x) => x.n > 0);

  const setup = [
    { done: !!ws.roblox_group_id, label: "Link your Roblox group", to: "integrations" },
    { done: !!staff.data?.length, label: "Load your staff from the group", to: "staff" },
    {
      done: Object.keys(ws.rank_access ?? {}).length > 0 || (ws.join_min_rank ?? 0) > 0,
      label: "Decide what each rank can do",
      to: "settings",
      search: { tab: "access" },
    },
    { done: !!ws.bot_connected_at, label: "Add the Discord bot", to: "integrations" },
    {
      done: !!ws.game_key_hash || ws.quota_mode === "discord",
      label: "Track time in your Roblox game",
      to: "settings",
      search: { tab: "connections" },
    },
  ];
  const ready = setup.filter((c) => c.done).length;

  const quota = ws.quota_points ?? 0;
  const people = activity.data?.people ?? [];
  const myName = String(user?.user_metadata?.["roblox_username"] ?? "").toLowerCase();
  const mine = people.find((p) => p.roblox_username.toLowerCase() === myName)?.points ?? 0;
  const met = people.filter((p) => p.points >= quota).length;

  return (
    <div className="page ov-page">
      <header className="ov-hello">
        <h1>Hi, {name.split(" ")[0]}</h1>
        <p>{ws.name}</p>
      </header>

      <GettingStartedCard workspaceId={workspaceId} />

      {ws.my_perms.admin && staff.data && ready < setup.length && (
        <section className="now-card">
          <header>
            <h2>Finish setting up</h2>
            <small>
              {ready} of {setup.length} done
            </small>
          </header>
          <ul className="need-list">
            {setup
              .filter((c) => !c.done)
              .map((c) => (
                <li key={c.label}>
                  <Link
                    to={`/w/$workspaceId/${c.to}` as "/w/$workspaceId"}
                    params={{ workspaceId }}
                    {...(c.search ? { search: c.search as never } : {})}
                    className="need-row"
                  >
                    <Circle size={16} />
                    <span>{c.label}</span>
                    <ArrowRight size={15} />
                  </Link>
                </li>
              ))}
          </ul>
        </section>
      )}

      {s && (
        <section className="now-card">
          <header>
            <h2>{needs.length ? "Needs you" : "You're all caught up"}</h2>
          </header>
          {needs.length ? (
            <ul className="need-list">
              {needs.map((x) => (
                <li key={x.one}>
                  <Link
                    to={`/w/$workspaceId/${x.to}` as "/w/$workspaceId"}
                    params={{ workspaceId }}
                    className="need-row"
                  >
                    <b>{x.n}</b>
                    <span>{one(x.n, x.one, x.many)}</span>
                    <ArrowRight size={15} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="now-none">Nothing is waiting on you.</p>
          )}
        </section>
      )}

      <div className="now-two">
        <ComingCard workspaceId={workspaceId} />
        <InGameCard workspaceId={workspaceId} />
      </div>

      {quota > 0 && activity.data && (
        <section className="now-card">
          <header>
            <h2>Your week</h2>
            <Link to="/w/$workspaceId/activity" params={{ workspaceId }} className="link">
              See everyone
            </Link>
          </header>
          <div className="ov-week">
            <p>
              <strong>{formatPoints(mine)}</strong> of {formatPoints(quota)} points
              {mine >= quota && ". You've met the goal."}
            </p>
            <QuotaBar value={mine} quota={quota} />
            {people.length > 0 && (
              <small>
                {met} of {people.length} active people have met the goal this week.
              </small>
            )}
          </div>
        </section>
      )}

      <MusicCornerCard ws={ws} />
    </div>
  );
}
