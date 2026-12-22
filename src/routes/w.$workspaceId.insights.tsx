import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, Download, Flame, Lock, TrendingDown, TrendingUp } from "lucide-react";
import { ErrorNote, PageHeader, Spinner } from "@/components/mantra/ui";
import { StatRow } from "@/components/mantra/mod-kit";
import { getInsights, type InsightPerson } from "@/lib/mantra/insights.functions";
import { formatPoints } from "@/lib/mantra/points";
import { useWorkspace } from "@/lib/mantra/hooks";

export const Route = createFileRoute("/w/$workspaceId/insights")({
  head: () => ({ meta: [{ title: "Mantra Insights" }, { name: "robots", content: "noindex" }] }),
  component: InsightsPage,
});

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEK_LABELS = ["3 weeks ago", "2 weeks ago", "Last week", "This week"];
const now = (p: InsightPerson) => p.weeks[3] ?? 0;
const before = (p: InsightPerson) => p.weeks[2] ?? 0;

/** One CSV cell. A leading = + - or @ is escaped so a spreadsheet never runs it as a formula. */
const cell = (v: string | number) => {
  const s = typeof v === "string" && /^[=+\-@]/.test(v) ? `'${v}` : String(v);
  return `"${s.replaceAll('"', '""')}"`;
};

function downloadCsv(people: InsightPerson[], workspace: string) {
  const rows = [
    ["Name", "Rank", ...WEEK_LABELS, "Weeks in a row", "On leave"],
    ...people.map((p) => [p.name, p.rank ?? "", ...p.weeks, p.streak, p.onLeave ? "Yes" : "No"]),
  ];
  const url = URL.createObjectURL(
    new Blob([rows.map((r) => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${workspace.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}-insights.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function InsightsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const load = useServerFn(getInsights);
  const q = useQuery({
    queryKey: ["insights", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  const d = q.data;
  return (
    <div className="page">
      <PageHeader
        eyebrow="Pro"
        title="Team insights"
        text="Four weeks of activity side by side: who's improving, who's slipping and when your team is busiest."
        {...(d && !d.locked
          ? {
              actions: (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => downloadCsv(d.people, ws?.name ?? "mantra")}
                >
                  <Download size={15} /> Export CSV
                </button>
              ),
            }
          : {})}
      />
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !d ? (
        <Spinner label="Reading four weeks of activity" />
      ) : d.locked ? (
        <div className="empty">
          <Lock size={22} />
          <h3>Insights are part of Pro</h3>
          <p>See week by week trends, quota streaks and who needs a nudge.</p>
          <Link to="/pricing" className="btn btn-light btn-sm">
            Compare plans
          </Link>
        </div>
      ) : (
        <Report quota={d.quota} people={d.people} weekTotals={d.weekTotals} weekdays={d.weekdays} />
      )}
    </div>
  );
}

function Report({
  quota,
  people,
  weekTotals,
  weekdays,
}: {
  quota: number;
  people: InsightPerson[];
  weekTotals: number[];
  weekdays: number[];
}) {
  const total = weekTotals[3] ?? 0;
  const last = weekTotals[2] ?? 0;
  const change = last > 0 ? Math.round(((total - last) / last) * 100) : null;
  const max = Math.max(1, ...weekTotals);
  const dayMax = Math.max(1, ...weekdays);
  const busiest = weekdays.indexOf(Math.max(...weekdays));
  const anyActivity = weekTotals.some((n) => n > 0);
  const working = people.filter((p) => !p.onLeave);
  const behind = quota > 0 ? working.filter((p) => now(p) < quota) : [];
  const streaks = people.filter((p) => p.streak >= 2).sort((a, b) => b.streak - a.streak);
  const movers = working
    .map((p) => ({ p, diff: now(p) - before(p) }))
    .filter((x) => x.diff !== 0)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
    .slice(0, 6);
  return (
    <>
      <StatRow
        items={[
          {
            key: "points",
            icon: change !== null && change < 0 ? TrendingDown : TrendingUp,
            tone: change !== null && change < 0 ? "amber" : "green",
            value: formatPoints(total),
            label: "Points this week",
            sub:
              change === null
                ? "Nothing last week to compare"
                : `${change >= 0 ? "+" : ""}${change}% on last week`,
          },
          {
            key: "behind",
            icon: TrendingDown,
            tone: behind.length ? "amber" : "green",
            value: behind.length,
            label: "Below the goal",
            sub: quota ? `Goal is ${formatPoints(quota)} points` : "No weekly goal set",
          },
          {
            key: "streaks",
            icon: Flame,
            tone: "green",
            value: streaks.length,
            label: "On a streak",
            sub: "Met the goal 2 weeks or more",
          },
          {
            key: "day",
            icon: CalendarDays,
            tone: "blue",
            value: anyActivity ? (DAYS[busiest] ?? "None") : "None yet",
            label: "Busiest day",
            sub: "Over the last 4 weeks, UTC",
          },
        ]}
      />
      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Week by week</h2>
              <p>Everyone's points added up.</p>
            </div>
          </div>
          <div className="in-bars">
            {weekTotals.map((n, i) => (
              <div key={WEEK_LABELS[i]} className={`in-bar ${i === 3 ? "is-now" : ""}`}>
                <span>{WEEK_LABELS[i]}</span>
                <i>
                  <b style={{ width: `${(n / max) * 100}%` }} />
                </i>
                <strong>{formatPoints(n)}</strong>
              </div>
            ))}
          </div>
        </section>
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Busiest days</h2>
              <p>A good guide for when to plan sessions.</p>
            </div>
          </div>
          <div className="in-days">
            {weekdays.map((n, i) => (
              <div key={DAYS[i]} title={`${DAYS[i]}: ${formatPoints(n)} points`}>
                <i>
                  <b
                    className={i === busiest && n > 0 ? "is-top" : ""}
                    style={{ height: `${(n / dayMax) * 100}%` }}
                  />
                </i>
                <span>{DAYS[i]?.slice(0, 3)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
      <div className="two-col">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Needs a nudge</h2>
              <p>Below the weekly goal. People on leave aren't counted.</p>
            </div>
          </div>
          {behind.length ? (
            <div className="list">
              {behind
                .slice()
                .sort((a, b) => now(a) - now(b))
                .slice(0, 10)
                .map((p) => (
                  <div key={p.key} className="list-row">
                    <div className="list-grow">
                      <strong>{p.name}</strong>
                      <small>{p.rank ?? "Not on the staff list"}</small>
                    </div>
                    <span className="muted">{formatPoints(quota - now(p))} pts to go</span>
                  </div>
                ))}
            </div>
          ) : (
            <p className="muted">
              {quota ? "Everyone has met the goal." : "Set a weekly goal to see who's behind."}
            </p>
          )}
        </section>
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Biggest changes</h2>
              <p>This week compared with last week.</p>
            </div>
          </div>
          {movers.length ? (
            <div className="list">
              {movers.map(({ p, diff }) => (
                <div key={p.key} className="list-row">
                  <div className="list-grow">
                    <strong>{p.name}</strong>
                    <small>
                      {p.streak >= 2 ? `${p.streak} weeks in a row` : (p.rank ?? "No rank")}
                    </small>
                  </div>
                  <span className={`in-diff ${diff > 0 ? "is-up" : "is-down"}`}>
                    {diff > 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                    {diff > 0 ? "+" : ""}
                    {formatPoints(diff)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="muted">Nothing has changed since last week.</p>
          )}
        </section>
      </div>
    </>
  );
}
