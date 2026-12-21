import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import {
  BadgeCheck,
  Gavel,
  Hourglass,
  ImageUp,
  Link2,
  RefreshCw,
  ShieldHalf,
  Undo2,
} from "lucide-react";
import { ErrorNote } from "@/components/mantra/ui";
import { PunishmentCard } from "@/components/mantra/punishment-card";
import {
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
import { listMyActions } from "@/lib/mantra/moderation.functions";
import { useWorkspace } from "@/lib/mantra/hooks";
import { GlassButton } from "@/components/liquid-glass";
import type { ReviewStatus } from "@/lib/mantra/types";

// Punishments you gave in the game: add the evidence, then see what leadership decided.

export const Route = createFileRoute("/w/$workspaceId/my-actions")({
  head: () => ({
    meta: [{ title: "Mantra My actions" }, { name: "robots", content: "noindex" }],
  }),
  component: MyActionsPage,
});

type Filter = "all" | Exclude<ReviewStatus, "none">;

function MyActionsPage() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const load = useServerFn(listMyActions);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<SortOrder>("newest");
  const q = useQuery({
    queryKey: ["my-actions", workspaceId],
    queryFn: () => load({ data: { id: workspaceId } }),
  });
  const all = useMemo(() => q.data?.actions ?? [], [q.data]);
  const shown = useMemo(
    () =>
      sortByDate(
        all.filter(
          (a) =>
            (filter === "all" || a.review_status === filter) &&
            matches(query, [a.target_username, a.target_user_id, a.command, a.args, a.id]),
        ),
        order,
      ),
    [all, filter, query, order],
  );
  const heads = useRobloxHeads(all.map((a) => a.target_user_id));
  if (!ws) return null;
  const count = (s: Filter) =>
    q.data ? (s === "all" ? all.length : all.filter((a) => a.review_status === s).length) : null;
  const pick = (k: string) => setFilter(filter === k ? "all" : (k as Filter));

  return (
    <div className="page mp-page">
      <ModHero
        icon={ShieldHalf}
        eyebrow="My moderation work"
        title="My actions"
        text="Every punishment you gave with Adonis in the game. Attach a screenshot or clip to each one so a reviewer can approve it. If one is declined, it's undone in the game."
        actions={
          <GlassButton material="clear"
            type="button"
            className="mp-btn is-outline"
            onClick={() => void q.refetch()}
            disabled={q.isFetching}
          >
            <RefreshCw size={14} className={q.isFetching ? "spin" : ""} /> Refresh
          </GlassButton>
        }
      />

      <StatRow
        active={filter}
        onPick={pick}
        items={[
          {
            key: "needs_evidence",
            icon: ImageUp,
            tone: "amber",
            value: count("needs_evidence"),
            label: "Needs evidence",
            sub: "Waiting on you",
          },
          {
            key: "pending",
            icon: Hourglass,
            tone: "blue",
            value: count("pending"),
            label: "Waiting for review",
            sub: "With a reviewer now",
          },
          {
            key: "approved",
            icon: BadgeCheck,
            tone: "green",
            value: count("approved"),
            label: "Approved",
            sub: "Signed off and kept",
          },
          {
            key: "declined",
            icon: Undo2,
            tone: "red",
            value: count("declined"),
            label: "Declined",
            sub: "Undone after review",
          },
        ]}
      />

      {q.data && !q.data.linked ? (
        <Notice
          tone="blue"
          icon={Link2}
          title="Link your Roblox account first"
          text="We match the commands you run in the game to you through your Roblox account."
        />
      ) : (
        <Panel
          title="My punishments"
          sub="Tap a status to filter, or search for a player, ID, command or reason."
          tools={
            <>
              <SearchBox
                value={query}
                onChange={setQuery}
                placeholder="Search player, ID, reason…"
              />
              <SortPick value={order} onChange={setOrder} />
            </>
          }
          head={
            <>
              <Chips
                value={filter}
                onChange={setFilter}
                options={[
                  { key: "all", label: "All", count: count("all") },
                  {
                    key: "needs_evidence",
                    label: "Needs evidence",
                    count: count("needs_evidence"),
                  },
                  { key: "pending", label: "Waiting for review", count: count("pending") },
                  { key: "approved", label: "Approved", count: count("approved") },
                  { key: "declined", label: "Declined", count: count("declined") },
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
              <span className="mp-icon tone-grey">
                <Gavel size={16} />
              </span>
              <strong>
                {query
                  ? "No punishments match that search"
                  : filter === "all"
                    ? "No punishments yet"
                    : "Nothing here right now"}
              </strong>
              <p>
                {query
                  ? "Try a different name, ID or word."
                  : "When you ban, kick or mute someone with Adonis in the game, it shows up here so you can add evidence."}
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
                  canReview={ws.my_perms.review}
                  invalidate={[
                    ["my-actions", workspaceId],
                    ["mod-summary", workspaceId],
                    ["mod-overview", workspaceId],
                  ]}
                />
              ))}
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}
