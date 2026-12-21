import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import {
  BadgeCheck,
  Check,
  Copy,
  Hourglass,
  Lock,
  RefreshCw,
  Scale,
  Undo2,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { ErrorNote, timeAgo } from "@/components/mantra/ui";
import { asked } from "@/components/mantra/blocks";
import {
  ActionPill,
  Chips,
  Face,
  MatchLine,
  ModHero,
  Notice,
  Panel,
  SearchBox,
  SortPick,
  StatRow,
  matches,
  sortByDate,
  useRobloxHeads,
  type SortOrder,
  ListSkeleton,
} from "@/components/mantra/mod-kit";
import { decideAppeal, listAppeals, type AppealRow } from "@/lib/mantra/moderation.functions";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import { useWorkspace } from "@/lib/mantra/hooks";

// Players asking for a punishment to be undone. Accepting undoes it, declining keeps it.

export const Route = createFileRoute("/w/$workspaceId/appeals")({
  head: () => ({
    meta: [{ title: "Mantra Appeals" }, { name: "robots", content: "noindex" }],
  }),
  component: AppealsPage,
});

type Tab = "pending" | "accepted" | "declined" | "all";

function AppealsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const [tab, setTab] = useState<Tab>("pending");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<SortOrder>("oldest");
  const load = useServerFn(listAppeals);
  const allowedRank = !!ws?.my_perms.review;
  // One load of everything, so the count on every filter is right.
  const q = useQuery({
    queryKey: ["appeals", workspaceId, "all"],
    queryFn: () => load({ data: { id: workspaceId, status: "all" } }),
    enabled: allowedRank,
    refetchInterval: 30000,
  });
  const [copied, setCopied] = useState(false);
  const all = useMemo(() => q.data?.appeals ?? [], [q.data]);
  const shown = useMemo(
    () =>
      sortByDate(
        all.filter(
          (a) =>
            (tab === "all" || a.status === tab) &&
            matches(query, [a.roblox_username, a.roblox_user_id, a.discord_id, a.reason]),
        ),
        order,
      ),
    [all, tab, query, order],
  );
  const heads = useRobloxHeads(all.map((a) => a.roblox_user_id));
  if (!ws) return null;
  const link = typeof window === "undefined" ? "/appeal" : `${window.location.origin}/appeal`;
  const count = (s: Tab) =>
    q.data ? (s === "all" ? all.length : all.filter((a) => a.status === s).length) : null;
  const waiting = all.filter((a) => a.status === "pending");
  const oldest = waiting.length
    ? waiting.reduce((a, b) => (a.created_at < b.created_at ? a : b))
    : null;
  const people = new Set(all.map((a) => a.roblox_user_id ?? a.discord_id ?? a.id)).size;
  const copy = async () => {
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="page mp-page">
      <ModHero
        icon={Scale}
        eyebrow="Second looks"
        title="Appeals"
        text="Players who think a punishment was unfair can ask for it to be undone. Read their side next to the original action, then accept to undo it or decline to keep it."
        actions={
          <>
            <GlassButton material="clear" type="button" className="mp-btn is-outline" onClick={() => void copy()}>
              {copied ? <Check size={14} /> : <Copy size={14} />} Copy appeal link
            </GlassButton>
            {allowedRank && (
              <GlassButton material="clear"
                type="button"
                className="mp-btn is-outline"
                onClick={() => void q.refetch()}
                disabled={q.isFetching}
              >
                <RefreshCw size={14} className={q.isFetching ? "spin" : ""} /> Refresh
              </GlassButton>
            )}
          </>
        }
      />
      {!allowedRank ? (
        <Notice
          tone="blue"
          icon={Lock}
          title="Only reviewers can open this"
          text='An admin can give your rank "Review punishments" in Settings, Who can do what.'
        />
      ) : q.data && !q.data.allowed ? (
        <Notice
          tone="amber"
          icon={Lock}
          title="Appeals are part of Pro"
          text="Punished players sign in with Roblox and Discord and appeal right from Mantra, even if they aren't in your workspace."
          action={
            <GlassButton asChild material="clear" className="mp-btn is-ghost"><Link to="/pricing" className="mp-btn is-ghost">
              See Pro
            </Link></GlassButton>
          }
        />
      ) : (
        <>
          {oldest && (
            <Notice
              tone="amber"
              icon={Hourglass}
              title={`${waiting.length} ${waiting.length === 1 ? "appeal is" : "appeals are"} waiting for you`}
              text={`The oldest came in ${timeAgo(oldest.created_at)}.`}
              action={
                tab !== "pending" ? (
                  <GlassButton material="clear"
                    type="button"
                    className="mp-btn is-ghost"
                    onClick={() => setTab("pending")}
                  >
                    Show them
                  </GlassButton>
                ) : undefined
              }
            />
          )}
          <StatRow
            active={tab}
            onPick={(k) => setTab(tab === k ? "all" : (k as Tab))}
            items={[
              {
                key: "pending",
                icon: Hourglass,
                tone: "amber",
                value: count("pending"),
                label: "Waiting",
                sub: "Need a decision",
              },
              {
                key: "accepted",
                icon: BadgeCheck,
                tone: "green",
                value: count("accepted"),
                label: "Accepted",
                sub: "Punishment undone",
              },
              {
                key: "declined",
                icon: Undo2,
                tone: "red",
                value: count("declined"),
                label: "Declined",
                sub: "Punishment kept",
              },
              {
                key: "all",
                icon: UsersRound,
                tone: "green",
                value: q.data ? people : null,
                label: "Players",
                sub: "Different people who appealed",
              },
            ]}
          />
          <Panel
            title="Appeal cases"
            sub={
              <>
                Players appeal at <code>{link}</code>. Share it in your game description or Discord.
              </>
            }
            tools={
              <>
                <SearchBox
                  value={query}
                  onChange={setQuery}
                  placeholder="Search player, ID, appeal…"
                />
                <SortPick value={order} onChange={setOrder} />
              </>
            }
            head={
              <>
                <Chips
                  value={tab}
                  onChange={setTab}
                  options={[
                    { key: "pending", label: "Waiting", count: count("pending") },
                    { key: "accepted", label: "Accepted", count: count("accepted") },
                    { key: "declined", label: "Declined", count: count("declined") },
                    { key: "all", label: "All", count: count("all") },
                  ]}
                />
                {q.data && <MatchLine n={shown.length} noun={["appeal", "appeals"]} />}
              </>
            }
          >
            {q.error ? (
              <div className="mp-pad">
                <ErrorNote error={q.error} />
              </div>
            ) : !q.data ? (
              <ListSkeleton />
            ) : !shown.length ? (
              <div className="mp-empty">
                <span className="mp-icon tone-grey">
                  <Scale size={16} />
                </span>
                <strong>
                  {query
                    ? "No appeals match that search"
                    : tab === "pending"
                      ? "No appeals waiting"
                      : "Nothing here yet"}
                </strong>
                <p>When a player appeals a ban, mute or Discord case, it shows up here.</p>
              </div>
            ) : (
              <div className="mp-list">
                {shown.map((a) => (
                  <AppealCard
                    key={a.id}
                    workspaceId={workspaceId}
                    a={a}
                    avatar={a.roblox_user_id ? heads[a.roblox_user_id] : null}
                  />
                ))}
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

const APPEAL_PILL: Record<AppealRow["status"], [string, string]> = {
  pending: ["Waiting", "amber"],
  accepted: ["Accepted", "green"],
  declined: ["Declined", "red"],
};

function AppealCard({
  workspaceId,
  a,
  avatar,
}: {
  workspaceId: string;
  a: AppealRow;
  avatar?: string | null | undefined;
}) {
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
  const reason =
    act?.source === "game"
      ? act.log.args
      : act?.source === "discord"
        ? act.modCase.reason
        : "The original action was deleted.";
  const by =
    act?.source === "game"
      ? act.log.roblox_username
      : act?.source === "discord"
        ? (act.modCase.moderator_name ?? "a moderator")
        : null;
  const evidence = act?.source === "game" ? (act.log.evidence ?? []) : [];
  const [label, tone] = APPEAL_PILL[a.status] ?? ["Waiting", "amber"];
  return (
    <GlassCard className={`mp-card is-${a.status} rounded-[20px]`}>
      <div className="mp-card-head">
        <Face src={avatar} name={a.roblox_username} size={42} />
        <div className="mp-row-main">
          <div className="mp-row-title">
            <strong>{a.roblox_username ?? "Unknown player"}</strong>
            <span className={`mp-pill tone-${tone} has-dot`}>
              <i aria-hidden />
              {label}
            </span>
          </div>
          <small className="mp-meta">
            {a.roblox_user_id && <span>Roblox {a.roblox_user_id}</span>}
            {a.discord_id && <span>Discord {a.discord_id}</span>}
          </small>
        </div>
        <small className="mp-row-time" title={new Date(a.created_at).toLocaleString()}>
          {timeAgo(a.created_at)}
        </small>
      </div>

      <div className="mp-card-body">
        <div className="mp-quote">
          <span className="mp-quote-label">
            The punishment
            {act?.source === "game" && <ActionPill command={act.log.command} />}
            {act?.source === "discord" && (
              <span className="mp-pill tone-blue is-soft">
                Discord {act.modCase.kind}, case #{act.modCase.number}
              </span>
            )}
          </span>
          {reason && <p>{reason}</p>}
          {(by || evidence.length > 0) && (
            <small className="mp-meta">
              {by && <span>by {by}</span>}
              {evidence.map((e, i) => (
                <a key={i} href={e.url} target="_blank" rel="noreferrer" className="link">
                  {e.name}
                </a>
              ))}
            </small>
          )}
        </div>
        <div className="mp-quote is-theirs">
          <span className="mp-quote-label">What they said</span>
          <p>{a.reason}</p>
        </div>
      </div>

      {a.status !== "pending" ? (
        <div className="mp-card-foot">
          <span className="mp-outcome">
            {a.status === "accepted" ? "Accepted" : "Declined"} by{" "}
            <strong>{a.decided_by_name ?? "a reviewer"}</strong>
            {a.decided_at ? `, ${timeAgo(a.decided_at)}` : ""}
            {a.decision_note ? `: "${a.decision_note}"` : ""}
          </span>
        </div>
      ) : (
        <div className="mp-card-foot">
          <span className="mp-foot-hint">Accepting undoes the punishment. Declining keeps it.</span>
          <div className="mp-card-actions">
            <GlassButton material="tinted"
              type="button"
              className="mp-btn is-outline is-danger"
              disabled={run.isPending}
              onClick={() =>
                void asked("Decline this appeal?", {
                  body: "The punishment stays. They'll see your note.",
                  confirmLabel: "Decline appeal",
                  input: {
                    placeholder: "Note for them (optional)",
                    multiline: true,
                    maxLength: 500,
                  },
                }).then((note) => note !== null && run.mutate({ decision: "decline", note }))
              }
            >
              <X size={14} /> Decline
            </GlassButton>
            <GlassButton material="tinted"
              type="button"
              className="mp-btn is-primary"
              disabled={run.isPending}
              onClick={() =>
                void asked("Accept this appeal?", {
                  body: "The punishment is undone (unbanned, unmuted or timeout lifted). They'll see your note.",
                  confirmLabel: "Accept and undo",
                  input: {
                    placeholder: "Note for them (optional)",
                    multiline: true,
                    maxLength: 500,
                  },
                }).then((note) => note !== null && run.mutate({ decision: "accept", note }))
              }
            >
              <Check size={14} /> Accept and undo
            </GlassButton>
          </div>
        </div>
      )}
    </GlassCard>
  );
}
