import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import {
  BadgeCheck,
  Ban,
  FileCheck2,
  Filter,
  Hourglass,
  ImageUp,
  ListChecks,
  Lock,
  RefreshCw,
  ShieldHalf,
  Terminal,
} from "lucide-react";
import { ErrorNote, timeAgo } from "@/components/mantra/ui";
import { PunishmentCard } from "@/components/mantra/punishment-card";
import {
  actionName,
  Chips,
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
import { listReviewQueue, moderationOverview } from "@/lib/mantra/moderation.functions";
import { useWorkspace } from "@/lib/mantra/hooks";
import { GlassButton } from "@/components/liquid-glass";
import type { AdonisLog } from "@/lib/mantra/types";

// Leadership's queue: in-game punishments with evidence, waiting for approve or decline.

export const Route = createFileRoute("/w/$workspaceId/review")({
  head: () => ({
    meta: [{ title: "Mantra Review queue" }, { name: "robots", content: "noindex" }],
  }),
  component: ReviewPage,
});

type Tab = "pending" | "needs_evidence" | "decided";
type Focus = "all" | "heavy" | "files" | "links";

const isHeavy = (l: AdonisLog) => actionName(l.command)[1] === "red";
const hasFiles = (l: AdonisLog) => (l.evidence ?? []).some((e) => e.kind === "file");
const hasLinks = (l: AdonisLog) => (l.evidence ?? []).some((e) => e.kind === "link");

function ReviewPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const [tab, setTab] = useState<Tab>("pending");
  const [focus, setFocus] = useState<Focus>("all");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<SortOrder>("oldest");
  const load = useServerFn(listReviewQueue);
  const loadOverview = useServerFn(moderationOverview);
  const allowed = !!ws?.my_perms.review;
  const q = useQuery({
    queryKey: ["review-queue", workspaceId, tab],
    queryFn: () => load({ data: { id: workspaceId, status: tab } }),
    enabled: allowed,
    refetchInterval: 20000,
  });
  const overview = useQuery({
    queryKey: ["mod-overview", workspaceId],
    queryFn: () => loadOverview({ data: { id: workspaceId } }),
    enabled: allowed,
  });
  const rows = useMemo(() => q.data ?? [], [q.data]);
  const shown = useMemo(
    () =>
      sortByDate(
        rows.filter(
          (l) =>
            (focus === "all" ||
              (focus === "heavy" && isHeavy(l)) ||
              (focus === "files" && hasFiles(l)) ||
              (focus === "links" && hasLinks(l))) &&
            matches(query, [
              l.target_username,
              l.target_user_id,
              l.roblox_username,
              l.command,
              l.args,
              l.id,
            ]),
        ),
        order,
      ),
    [rows, focus, query, order],
  );
  const heads = useRobloxHeads(rows.map((l) => l.target_user_id));
  if (!ws) return null;
  const t = overview.data?.totals;
  const pendingRows = tab === "pending" ? rows : null;
  const oldest = pendingRows?.length
    ? pendingRows.reduce((a, b) => (a.created_at < b.created_at ? a : b))
    : null;
  const n = (f: (l: AdonisLog) => boolean) => (q.data ? rows.filter(f).length : null);

  return (
    <div className="page mp-page">
      <ModHero
        icon={ListChecks}
        eyebrow="Moderation review"
        title="Review queue"
        text="Punishments from your game that now have evidence. Look at the reason and the proof, then approve to keep it or decline to undo it in the game."
        actions={
          allowed ? (
            <GlassButton material="clear"
              type="button"
              className="mp-btn is-outline"
              onClick={() => {
                void q.refetch();
                void overview.refetch();
              }}
              disabled={q.isFetching}
            >
              <RefreshCw size={14} className={q.isFetching ? "spin" : ""} /> Refresh
            </GlassButton>
          ) : undefined
        }
      />
      {!allowed ? (
        <Notice
          tone="blue"
          icon={Lock}
          title="Only reviewers can open this"
          text='An admin can give your rank "Review punishments" in Settings, Who can do what.'
        />
      ) : (
        <>
          {!ws.adonis_enabled && (
            <Notice
              tone="amber"
              icon={Terminal}
              title="In-game logging is off"
              text="Punishments only show up here once logging is on and the plugin is in your game."
              action={
                <GlassButton asChild material="clear" className="mp-btn is-ghost"><Link
                  to="/w/$workspaceId/adonis"
                  params={{ workspaceId }}
                  className="mp-btn is-ghost"
                >
                  Set it up
                </Link></GlassButton>
              }
            />
          )}
          <StatRow
            items={[
              {
                key: "pending",
                icon: Hourglass,
                tone: "amber",
                value: t?.pending,
                label: "Ready to review",
                sub: "Evidence is attached",
              },
              {
                key: "needs",
                icon: ImageUp,
                tone: "blue",
                value: t?.needsEvidence,
                label: "Missing evidence",
                sub: "Moderator hasn't added it yet",
              },
              {
                key: "heavy",
                icon: Ban,
                tone: "red",
                value: n(isHeavy),
                label: "Bans waiting",
                sub: "Temporary and permanent bans",
              },
              {
                key: "oldest",
                icon: ShieldHalf,
                tone: "green",
                value:
                  tab !== "pending"
                    ? "On Ready tab"
                    : oldest
                      ? timeAgo(oldest.created_at)
                      : q.data
                        ? "None"
                        : null,
                label: "Oldest waiting",
                sub: oldest
                  ? `${oldest.target_username ?? "A player"}, by ${oldest.roblox_username}`
                  : "Nothing is waiting",
              },
            ]}
          />
          <Panel
            title={
              tab === "pending"
                ? "Ready for a decision"
                : tab === "needs_evidence"
                  ? "Missing evidence"
                  : "Already decided"
            }
            sub={
              tab === "pending"
                ? "Oldest first, so nobody waits too long. Switch to newest to see what just came in."
                : tab === "needs_evidence"
                  ? "You can decline these without evidence. Approving needs proof first."
                  : "Punishments that were approved or declined, latest decision first."
            }
            tools={
              <>
                <SearchBox
                  value={query}
                  onChange={setQuery}
                  placeholder="Search player, moderator, reason…"
                />
                <SortPick value={order} onChange={setOrder} />
              </>
            }
            head={
              <>
                <Chips
                  label="Show"
                  icon={ListChecks}
                  value={tab}
                  onChange={(k) => {
                    setTab(k);
                    setFocus("all");
                    setOrder(k === "pending" ? "oldest" : "newest");
                  }}
                  options={[
                    { key: "pending", label: "Ready to review", count: t?.pending ?? null },
                    {
                      key: "needs_evidence",
                      label: "Missing evidence",
                      count: t?.needsEvidence ?? null,
                    },
                    { key: "decided", label: "Decided", count: t ? t.approved + t.declined : null },
                  ]}
                />
                <Chips
                  label="Focus"
                  icon={Filter}
                  value={focus}
                  onChange={setFocus}
                  options={[
                    { key: "all", label: "Everything", count: n(() => true) },
                    { key: "heavy", label: "Bans only", count: n(isHeavy) },
                    { key: "files", label: "Uploaded files", count: n(hasFiles) },
                    { key: "links", label: "Links", count: n(hasLinks) },
                  ]}
                />
                {q.data && <MatchLine n={shown.length} noun={["punishment", "punishments"]} />}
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
                <span className="mp-icon tone-green">
                  {tab === "pending" ? <BadgeCheck size={16} /> : <FileCheck2 size={16} />}
                </span>
                <strong>
                  {query || focus !== "all"
                    ? "Nothing matches this view"
                    : tab === "pending"
                      ? "Queue clear"
                      : tab === "needs_evidence"
                        ? "Nothing is missing evidence"
                        : "Nothing decided yet"}
                </strong>
                <p>
                  {query || focus !== "all"
                    ? "Clear the search or pick Everything to see the full list."
                    : tab === "pending"
                      ? "Nothing is waiting for a decision right now. New punishments land here as soon as evidence is added."
                      : tab === "needs_evidence"
                        ? "Every punishment has its evidence attached."
                        : "Approved and declined punishments show up here."}
                </p>
              </div>
            ) : (
              <div className="mp-list">
                {shown.map((log) => (
                  <PunishmentCard
                    key={log.id}
                    workspaceId={workspaceId}
                    log={log}
                    avatar={log.target_user_id ? heads[log.target_user_id] : null}
                    canEdit
                    canReview
                    invalidate={[
                      ["review-queue", workspaceId],
                      ["mod-summary", workspaceId],
                      ["mod-overview", workspaceId],
                    ]}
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
