import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  BadgeCheck,
  Ban,
  CalendarClock,
  FileStack,
  Filter,
  Gavel,
  Hourglass,
  ImageUp,
  Inbox,
  LayoutDashboard,
  ListChecks,
  MessageSquareWarning,
  Paperclip,
  RefreshCw,
  ScrollText,
  Send,
  ShieldHalf,
  Siren,
  TimerReset,
  Undo2,
  UserRoundSearch,
  UserX,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { ErrorNote, timeAgo } from "@/components/mantra/ui";
import {
  Chips,
  Face,
  discordAvatar,
  MatchLine,
  ModHero,
  Notice,
  Panel,
  SearchBox,
  SortPick,
  StatRow,
  matches,
  sortByDate,
  type SortOrder,
  type Tone,
  ListSkeleton,
} from "@/components/mantra/mod-kit";
import { useDisplayName } from "@/components/mantra/user-menu";
import { GlassButton, GlassCard } from "@/components/liquid-glass";
import {
  listMyModCases,
  listModCases,
  listReviewQueue,
  reviewModCase,
  searchModHistory,
  updateMyModCase,
  type ModBotCase,
  type ReviewCase,
  type ReviewStatus,
} from "@/lib/mantra/modbot.functions";

// Mantra Moderation pages in the site Moderation portal (/admin), with the same layout as
// a workspace's Moderation portal: a header, numbers you can tap, then one panel with
// search, sort and filters above the list.
//   Moderation home  what's waiting on you and the latest cases
//   My actions       your own cases; the bot DMs a link here to add evidence
//   Review queue     approve, ask for changes or decline (declining undoes it in Discord)
//   Player history   every case for one member
//   Cases            everything the bot did, with this week's numbers

const ACTION: Record<ModBotCase["action"], [string, Tone]> = {
  warn: ["Warning", "amber"],
  timeout: ["Timeout", "blue"],
  kick: ["Kick", "amber"],
  ban: ["Ban", "red"],
  unban: ["Unban", "green"],
  delete: ["Message removed", "grey"],
};
const STATUS: Record<ReviewStatus, [string, Tone]> = {
  pending: ["Waiting for review", "blue"],
  changes_requested: ["Changes requested", "amber"],
  approved: ["Approved", "green"],
  declined: ["Declined and undone", "red"],
};

function ActionTag({ action }: { action: ModBotCase["action"] }) {
  const [label, tone] = ACTION[action] ?? [action, "grey"];
  return <span className={`mp-pill tone-${tone} is-soft`}>{label}</span>;
}
function StatusTag({ status }: { status: ReviewStatus | null | undefined }) {
  if (!status) return <span className="mp-pill tone-grey">No review</span>;
  const [label, tone] = STATUS[status];
  return (
    <span className={`mp-pill tone-${tone} has-dot`}>
      <i aria-hidden />
      {label}
    </span>
  );
}

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("That file couldn't be read."));
    r.readAsDataURL(file);
  });
}

function useScrollTo(focus: string | undefined, ready: unknown) {
  useEffect(() => {
    if (focus && ready)
      document.getElementById(`case-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus, ready]);
}

const needsMe = (c: ModBotCase) =>
  c.review_status === "changes_requested" ||
  (c.review_status === "pending" && !(c.evidence ?? []).length);

const searchFields = (c: ModBotCase | ReviewCase) => [
  c.user_name,
  c.user_id,
  c.reason,
  c.number,
  c.moderator_name,
  "server" in c ? c.server : null,
];

function RefreshBtn({ busy, onClick }: { busy: boolean; onClick: () => void }) {
  return (
    <GlassButton material="clear" type="button" className="mp-btn is-outline" onClick={onClick} disabled={busy}>
      <RefreshCw size={14} className={busy ? "spin" : ""} /> Refresh
    </GlassButton>
  );
}

function Nothing({ icon: Icon, title, text }: { icon: typeof Inbox; title: string; text: string }) {
  return (
    <div className="mp-empty">
      <span className="mp-icon tone-green">
        <Icon size={16} />
      </span>
      <strong>{title}</strong>
      <p>{text}</p>
    </div>
  );
}

// ------------------------------------------------------------------ moderation home
/** The site Moderation portal's front page: what's waiting, this week, the latest cases. */
export function ModHomeTab({
  canReview,
  onOpen,
}: {
  canReview: boolean;
  onOpen: (tab: "modactions" | "modreview" | "modcases") => void;
}) {
  const { name } = useDisplayName();
  const loadMine = useServerFn(listMyModCases);
  const loadQueue = useServerFn(listReviewQueue);
  const loadAll = useServerFn(listModCases);
  const mine = useQuery({ queryKey: ["my-mod-cases"], queryFn: () => loadMine() });
  const queue = useQuery({
    queryKey: ["mod-review-queue"],
    queryFn: () => loadQueue(),
    enabled: canReview,
  });
  const all = useQuery({
    queryKey: ["mod-cases"],
    queryFn: () => loadAll(),
    enabled: canReview,
    refetchInterval: 30000,
  });
  const myNeeds = (mine.data?.cases ?? []).filter(needsMe).length;
  const ready = (queue.data?.cases ?? []).filter((c) => c.review_status === "pending");
  const onHold = (queue.data?.cases ?? []).filter((c) => c.review_status === "changes_requested");
  const cases = all.data ?? [];
  const week = Date.now() - 7 * 86400000;
  const thisWeek = cases.filter((c) => new Date(c.created_at).getTime() > week);
  const waiting = myNeeds + (canReview ? ready.length : 0);
  const loaded = !!mine.data && (!canReview || !!queue.data);

  return (
    <>
      <ModHero
        icon={LayoutDashboard}
        eyebrow="Mantra Moderation"
        title={`Hi, ${name.split(/\s+/)[0] ?? name}`}
        text={
          canReview
            ? "Cases from the Mantra Moderation bot that need evidence or a decision, and what happened in your servers this week."
            : "Cases you made with the Mantra Moderation bot. Add evidence so a reviewer can sign them off."
        }
        actions={
          <GlassButton material="tinted"
            type="button"
            className="mp-btn is-primary"
            onClick={() => onOpen(canReview ? "modreview" : "modactions")}
          >
            {canReview ? "Open the review queue" : "Add my evidence"} <ArrowRight size={15} />
          </GlassButton>
        }
        aside={
          <div className="mp-todo">
            <div className="mp-todo-head">
              <div>
                <small>Waiting on you</small>
                <strong>Mantra Moderation</strong>
              </div>
              <span className="mp-icon tone-green">
                <ShieldHalf size={16} />
              </span>
            </div>
            <div className="mp-todo-grid">
              {canReview && (
                <button
                  type="button"
                  className="mp-todo-tile tone-amber"
                  onClick={() => onOpen("modreview")}
                >
                  <strong>{queue.data ? ready.length : "..."}</strong>
                  <small>Ready to review</small>
                </button>
              )}
              <button
                type="button"
                className="mp-todo-tile tone-green"
                onClick={() => onOpen("modactions")}
              >
                <strong>{mine.data ? myNeeds : "..."}</strong>
                <small>Missing my evidence</small>
              </button>
            </div>
          </div>
        }
      />
      {loaded &&
        (waiting === 0 ? (
          <Notice
            tone="green"
            icon={BadgeCheck}
            title="You're all caught up"
            text={
              canReview
                ? "Your cases have their evidence, and nothing is waiting for a decision."
                : "Every case you made has its evidence."
            }
          />
        ) : (
          <Notice
            tone="amber"
            icon={Hourglass}
            title={`${waiting} ${waiting === 1 ? "case needs" : "cases need"} you`}
            text={[
              myNeeds ? `${myNeeds} missing your evidence` : null,
              canReview && ready.length ? `${ready.length} ready to review` : null,
            ]
              .filter(Boolean)
              .join(", ")}
            action={
              <GlassButton material="clear"
                type="button"
                className="mp-btn is-ghost"
                onClick={() => onOpen(myNeeds || !canReview ? "modactions" : "modreview")}
              >
                Start <ArrowRight size={14} />
              </GlassButton>
            }
          />
        ))}
      {canReview && (
        <>
          <Panel title="This week" sub="Everything Mantra Moderation did in the last 7 days.">
            <StatRow
              items={[
                {
                  key: "all",
                  icon: FileStack,
                  tone: "green",
                  value: all.data ? thisWeek.length : null,
                  label: "Cases",
                  sub: `${cases.length} in total`,
                },
                {
                  key: "hold",
                  icon: MessageSquareWarning,
                  tone: "amber",
                  value: queue.data ? onHold.length : null,
                  label: "On hold",
                  sub: "Sent back for changes",
                },
                {
                  key: "bans",
                  icon: Ban,
                  tone: "red",
                  value: all.data ? thisWeek.filter((c) => c.action === "ban").length : null,
                  label: "Bans",
                  sub: "Removed from a server",
                },
                {
                  key: "auto",
                  icon: Siren,
                  tone: "blue",
                  value: all.data ? thisWeek.filter((c) => c.source === "automation").length : null,
                  label: "Automatic",
                  sub: "Made by the bot itself",
                },
              ]}
            />
          </Panel>
          <Panel
            title="Latest cases"
            sub="The newest cases across the servers you look after."
            tools={
              <button type="button" className="mp-viewall" onClick={() => onOpen("modcases")}>
                All cases <ArrowRight size={14} />
              </button>
            }
          >
            {all.error ? (
              <div className="mp-pad">
                <ErrorNote error={all.error} />
              </div>
            ) : !all.data ? (
              <ListSkeleton />
            ) : !cases.length ? (
              <Nothing
                icon={Inbox}
                title="No cases yet"
                text="Warnings, timeouts, kicks and bans from Mantra Moderation show up here."
              />
            ) : (
              <ul className="mp-rows">
                {cases.slice(0, 6).map((c) => (
                  <li key={c.id} className="mp-row">
                    <Face
                      src={discordAvatar(c.user_id, c.user_avatar)}
                      name={c.user_name ?? c.user_id}
                    />
                    <div className="mp-row-main">
                      <div className="mp-row-title">
                        <strong>{c.user_name ?? c.user_id}</strong>
                        <ActionTag action={c.action} />
                        {c.review_status && <StatusTag status={c.review_status} />}
                      </div>
                      {c.reason && <p className="mp-row-text">{c.reason}</p>}
                      <small className="mp-meta">
                        <span>Case {c.number}</span>
                        <span>by {c.moderator_name ?? "a moderator"}</span>
                        <span>{c.server}</span>
                        {(c.evidence ?? []).length > 0 && (
                          <span>
                            <Paperclip size={12} /> Evidence attached
                          </span>
                        )}
                      </small>
                    </div>
                    <small className="mp-row-time">{timeAgo(c.created_at)}</small>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ my actions
type MineFilter = "all" | "needs" | "pending" | "approved" | "declined";

/** My actions: your own cases, with the same tiles and filters as a workspace's My actions. */
export function MyActionsTab({ focus }: { focus?: string | undefined }) {
  const load = useServerFn(listMyModCases);
  const q = useQuery({ queryKey: ["my-mod-cases"], queryFn: () => load() });
  const [filter, setFilter] = useState<MineFilter>("all");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<SortOrder>("newest");
  useScrollTo(focus, q.data);
  const cases = useMemo(() => q.data?.cases ?? [], [q.data]);
  const is = (f: MineFilter) => (c: ModBotCase) =>
    f === "all"
      ? true
      : f === "needs"
        ? needsMe(c)
        : f === "pending"
          ? c.review_status === "pending" && !needsMe(c)
          : c.review_status === f;
  const count = (f: MineFilter) => (q.data ? cases.filter(is(f)).length : null);
  const shown = sortByDate(
    cases.filter((c) => is(filter)(c) && matches(query, searchFields(c))),
    order,
  );

  return (
    <>
      <ModHero
        icon={ImageUp}
        eyebrow="Mantra Moderation"
        title="My actions"
        text="Every warning, timeout, kick and ban you gave with Mantra Moderation. Add a screenshot or clip to each one so a reviewer can approve it. Declined ones are undone in Discord."
        actions={<RefreshBtn busy={q.isFetching} onClick={() => void q.refetch()} />}
      />
      <StatRow
        active={filter}
        onPick={(k) => setFilter(filter === k ? "all" : (k as MineFilter))}
        items={[
          {
            key: "needs",
            icon: ImageUp,
            tone: "amber",
            value: count("needs"),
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
            sub: "Undone in Discord",
          },
        ]}
      />
      {q.data && !q.data.linked ? (
        <Notice
          tone="blue"
          icon={UserRoundSearch}
          title="Sign in with Discord first"
          text="Your cases are matched to the Discord account you moderate with."
        />
      ) : (
        <Panel
          title="My cases"
          sub="Tap a number to filter, or search for a member, ID, case number or reason."
          tools={
            <>
              <SearchBox value={query} onChange={setQuery} placeholder="Search member, ID, case…" />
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
                  { key: "needs", label: "Needs evidence", count: count("needs") },
                  { key: "pending", label: "Waiting for review", count: count("pending") },
                  { key: "approved", label: "Approved", count: count("approved") },
                  { key: "declined", label: "Declined", count: count("declined") },
                ]}
              />
              {q.data && <MatchLine n={shown.length} noun={["case", "cases"]} />}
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
            <Nothing
              icon={Gavel}
              title={query ? "No cases match that search" : "Nothing here right now"}
              text={
                query
                  ? "Try a different name, ID or word."
                  : "When you warn, time out, kick or ban someone with Mantra Moderation, it shows up here for you to add evidence."
              }
            />
          ) : (
            <div className="mp-list">
              {shown.map((c) => (
                <CaseCard key={c.id} c={c} focused={c.id === focus} />
              ))}
            </div>
          )}
        </Panel>
      )}
    </>
  );
}

// ------------------------------------------------------------------ review queue
type QueueTab = "ready" | "changes" | "decided";
type Focus = "all" | "bans" | "evidence" | "auto";

/** Review queue: ready, changes requested and decided, like a workspace's review queue. */
export function ReviewQueueTab({
  focus,
  switcher,
}: {
  focus?: string | undefined;
  /** Picks between cases, flags and pictures, shown under the header. */
  switcher?: ReactNode;
}) {
  const load = useServerFn(listReviewQueue);
  const q = useQuery({
    queryKey: ["mod-review-queue"],
    queryFn: () => load(),
    refetchInterval: 30000,
  });
  const all = useMemo(() => q.data?.cases ?? [], [q.data]);
  const [tab, setTab] = useState<QueueTab>("ready");
  const [view, setView] = useState<Focus>("all");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<SortOrder>("oldest");
  useEffect(() => {
    const c = focus ? all.find((x) => x.id === focus) : null;
    if (c?.review_status === "changes_requested") setTab("changes");
    else if (c?.review_status === "approved" || c?.review_status === "declined") setTab("decided");
  }, [focus, all]);
  useScrollTo(focus, q.data);
  const ready = all.filter((c) => c.review_status === "pending");
  const changes = all.filter((c) => c.review_status === "changes_requested");
  const decided = all.filter(
    (c) => c.review_status === "approved" || c.review_status === "declined",
  );
  const list = tab === "ready" ? ready : tab === "changes" ? changes : decided;
  const fits = (f: Focus) => (c: ReviewCase) =>
    f === "all" ||
    (f === "bans" && c.action === "ban") ||
    (f === "evidence" && (c.evidence ?? []).length > 0) ||
    (f === "auto" && c.source === "automation");
  const n = (f: Focus) => (q.data ? list.filter(fits(f)).length : null);
  const shown = sortByDate(
    list.filter((c) => fits(view)(c) && matches(query, searchFields(c))),
    order,
  );
  const mineReady = ready;
  const oldest = mineReady.length
    ? mineReady.reduce((a, b) => (a.created_at < b.created_at ? a : b))
    : null;

  return (
    <>
      <ModHero
        icon={ListChecks}
        eyebrow="Mantra Moderation"
        title="Review queue"
        text="Cases from the Mantra Moderation bot. Check the reason and evidence, then approve to keep it, send it back for changes, or decline to undo it in Discord."
        actions={<RefreshBtn busy={q.isFetching} onClick={() => void q.refetch()} />}
      />
      {switcher}
      {q.data && !q.data.reviewer ? (
        <Notice
          tone="blue"
          icon={ShieldHalf}
          title="You don't review any servers yet"
          text="An admin can add you as a reviewer in Admin, Mantra Moderation."
        />
      ) : (
        <>
          <StatRow
            items={[
              {
                key: "ready",
                icon: Hourglass,
                tone: "amber",
                value: q.data ? mineReady.length : null,
                label: "Ready to review",
                sub: "Evidence and reason to check",
              },
              {
                key: "changes",
                icon: MessageSquareWarning,
                tone: "blue",
                value: q.data ? changes.length : null,
                label: "On hold",
                sub: "Waiting for the moderator",
              },
              {
                key: "bans",
                icon: Ban,
                tone: "red",
                value: q.data ? ready.filter((c) => c.action === "ban").length : null,
                label: "Bans waiting",
                sub: "Biggest impact first",
              },
              {
                key: "oldest",
                icon: CalendarClock,
                tone: "green",
                value: oldest ? timeAgo(oldest.created_at) : q.data ? "None" : null,
                label: "Oldest waiting",
                sub: oldest ? `Case ${oldest.number}, ${oldest.server}` : "Nothing is waiting",
              },
            ]}
          />
          <Panel
            title={
              tab === "ready"
                ? "Ready for a decision"
                : tab === "changes"
                  ? "Sent back for changes"
                  : "Already decided"
            }
            sub={
              tab === "ready"
                ? "Oldest first, so nobody waits too long. Your own cases are in here too."
                : tab === "changes"
                  ? "These come back here once the moderator updates them."
                  : "Approved and declined cases."
            }
            tools={
              <>
                <SearchBox
                  value={query}
                  onChange={setQuery}
                  placeholder="Search member, moderator, case…"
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
                    setView("all");
                    setOrder(k === "ready" ? "oldest" : "newest");
                  }}
                  options={[
                    { key: "ready", label: "Ready to review", count: q.data ? ready.length : null },
                    { key: "changes", label: "On hold", count: q.data ? changes.length : null },
                    { key: "decided", label: "Decided", count: q.data ? decided.length : null },
                  ]}
                />
                <Chips
                  label="Focus"
                  icon={Filter}
                  value={view}
                  onChange={setView}
                  options={[
                    { key: "all", label: "Everything", count: n("all") },
                    { key: "bans", label: "Bans only", count: n("bans") },
                    { key: "evidence", label: "Has evidence", count: n("evidence") },
                    { key: "auto", label: "Automatic", count: n("auto") },
                  ]}
                />
                {q.data && <MatchLine n={shown.length} noun={["case", "cases"]} />}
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
              <Nothing
                icon={BadgeCheck}
                title={
                  query || view !== "all"
                    ? "Nothing matches this view"
                    : tab === "ready"
                      ? "Queue clear"
                      : tab === "changes"
                        ? "Nothing on hold"
                        : "Nothing decided yet"
                }
                text={
                  query || view !== "all"
                    ? "Clear the search or pick Everything to see the full list."
                    : tab === "ready"
                      ? "Nothing is waiting for a decision right now."
                      : tab === "changes"
                        ? "Cases sent back to a moderator wait here until they update them."
                        : "Approved and declined cases show up here."
                }
              />
            ) : (
              <div className="mp-list">
                {shown.map((c) => (
                  <ReviewCard key={c.id} c={c} focused={c.id === focus} />
                ))}
              </div>
            )}
          </Panel>
        </>
      )}
    </>
  );
}

// ------------------------------------------------------------------ player history
/** Player history: one search bar, every case for that member. */
export function PlayerHistoryTab() {
  const find = useServerFn(searchModHistory);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<SortOrder>("newest");
  const q = useQuery({
    queryKey: ["mod-history", query],
    queryFn: () => find({ data: { query } }),
    enabled: query.length >= 2,
  });
  const rows = q.data ?? [];
  const shown = sortByDate(rows, order);
  const by = (a: ModBotCase["action"]) => rows.filter((c) => c.action === a).length;

  return (
    <>
      <ModHero
        icon={UserRoundSearch}
        eyebrow="Mantra Moderation"
        title="Player history"
        text="Search a Discord username or ID to see every case Mantra Moderation has on them, across all the servers you look after."
      />
      {query && q.data && rows.length > 0 && (
        <StatRow
          items={[
            {
              key: "warn",
              icon: MessageSquareWarning,
              tone: "amber",
              value: by("warn"),
              label: "Warnings",
              sub: "All time",
            },
            {
              key: "timeout",
              icon: TimerReset,
              tone: "blue",
              value: by("timeout"),
              label: "Timeouts",
              sub: "All time",
            },
            {
              key: "kick",
              icon: UserX,
              tone: "amber",
              value: by("kick"),
              label: "Kicks",
              sub: "All time",
            },
            {
              key: "ban",
              icon: Ban,
              tone: "red",
              value: by("ban"),
              label: "Bans",
              sub: "All time",
            },
          ]}
        />
      )}
      <Panel
        title="Look someone up"
        sub="Type at least two characters, then press Search."
        tools={query && rows.length > 0 ? <SortPick value={order} onChange={setOrder} /> : null}
        head={
          <form
            className="mp-lookup"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(input.trim());
            }}
          >
            <SearchBox value={input} onChange={setInput} placeholder="Discord username or ID" />
            <GlassButton material="tinted" type="submit" className="mp-btn is-primary" disabled={input.trim().length < 2}>
              Search
            </GlassButton>
          </form>
        }
      >
        {!query ? (
          <Nothing
            icon={UserRoundSearch}
            title="Who are you looking for?"
            text="Type a Discord username, or paste a Discord ID."
          />
        ) : q.isPending ? (
          <ListSkeleton />
        ) : q.error ? (
          <div className="mp-pad">
            <ErrorNote error={q.error} />
          </div>
        ) : !rows.length ? (
          <Nothing
            icon={UserRoundSearch}
            title="No cases found"
            text="That member has a clean record in the servers you look after."
          />
        ) : (
          <div className="mp-list">
            {shown.map((c) => (
              <ReviewCard key={c.id} c={c} focused={false} />
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}

// ------------------------------------------------------------------ cases
const KIND_LABEL = {
  warn: "Warnings",
  timeout: "Timeouts",
  kick: "Kicks",
  ban: "Bans",
  unban: "Unbans",
  delete: "Removed messages",
} as const;
type Kind = keyof typeof KIND_LABEL;

/** Cases: everything Mantra Moderation did, with this week's numbers, search and type filters. */
export function CasesTab() {
  const load = useServerFn(listModCases);
  const q = useQuery({ queryKey: ["mod-cases"], queryFn: () => load(), refetchInterval: 30000 });
  const [query, setQuery] = useState("");
  const [type, setType] = useState<"all" | Kind>("all");
  const [order, setOrder] = useState<SortOrder>("newest");
  const all = useMemo(() => q.data ?? [], [q.data]);
  const week = Date.now() - 7 * 86400000;
  const weekly = (k: Kind) =>
    q.data
      ? all.filter((c) => c.action === k && new Date(c.created_at).getTime() > week).length
      : null;
  const total = (k: "all" | Kind) =>
    q.data ? (k === "all" ? all.length : all.filter((c) => c.action === k).length) : null;
  const shown = sortByDate(
    all.filter((c) => (type === "all" || c.action === type) && matches(query, searchFields(c))),
    order,
  );

  return (
    <>
      <ModHero
        icon={ScrollText}
        eyebrow="Mantra Moderation"
        title="Cases"
        text="Every warning, timeout, kick and ban from Mantra Moderation. Each one has a number, so you can pull up anyone's history in seconds."
        actions={<RefreshBtn busy={q.isFetching} onClick={() => void q.refetch()} />}
      />
      <StatRow
        active={type}
        onPick={(k) => setType(type === k ? "all" : (k as Kind))}
        items={[
          {
            key: "warn",
            icon: MessageSquareWarning,
            tone: "amber",
            value: weekly("warn"),
            label: "Warnings",
            sub: "This week",
          },
          {
            key: "timeout",
            icon: TimerReset,
            tone: "blue",
            value: weekly("timeout"),
            label: "Timeouts",
            sub: "This week",
          },
          {
            key: "kick",
            icon: UserX,
            tone: "amber",
            value: weekly("kick"),
            label: "Kicks",
            sub: "This week",
          },
          {
            key: "ban",
            icon: Ban,
            tone: "red",
            value: weekly("ban"),
            label: "Bans",
            sub: "This week",
          },
        ]}
      />
      <Panel
        title="All cases"
        sub="The latest cases from every server you look after."
        tools={
          <>
            <SearchBox value={query} onChange={setQuery} placeholder="Search member, ID, reason…" />
            <SortPick value={order} onChange={setOrder} />
          </>
        }
        head={
          <>
            <Chips
              label="Type"
              icon={Gavel}
              value={type}
              onChange={setType}
              options={[
                { key: "all" as const, label: "All types", count: total("all") },
                ...(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({
                  key: k,
                  label: KIND_LABEL[k],
                  count: total(k),
                })),
              ]}
            />
            {q.data && <MatchLine n={shown.length} noun={["case", "cases"]} />}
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
          <Nothing
            icon={Gavel}
            title={all.length ? "No cases match" : "No cases yet"}
            text={
              all.length
                ? "Try another search or type."
                : "Warnings, timeouts, kicks and bans from Mantra Moderation show up here."
            }
          />
        ) : (
          <div className="mp-list">
            {shown.map((c) => (
              <ReviewCard key={c.id} c={c} focused={false} />
            ))}
          </div>
        )}
      </Panel>
    </>
  );
}

// ------------------------------------------------------------------ cards
function CaseHead({ c }: { c: ModBotCase | ReviewCase }) {
  const created = new Date(c.created_at);
  return (
    <div className="mp-card-head">
      <Face
        src={discordAvatar(c.user_id, c.user_avatar)}
        name={c.user_name ?? c.user_id}
        size={42}
      />
      <div className="mp-row-main">
        <div className="mp-row-title">
          <strong>{c.user_name ?? c.user_id}</strong>
          <ActionTag action={c.action} />
          <StatusTag status={c.review_status} />
        </div>
        <small className="mp-meta">
          <span>Case {c.number}</span>
          <span>{c.user_id}</span>
          {"server" in c && (
            <span>
              by {c.moderator_name ?? "a moderator"} in {c.server}
            </span>
          )}
          {c.source === "automation" && <span>Automatic</span>}
          {c.duration_minutes ? <span>{formatLength(c.duration_minutes)}</span> : null}
        </small>
      </div>
      <span className="mp-row-time" title={created.toLocaleString()}>
        {timeAgo(c.created_at)}
        <small>
          {created.toLocaleDateString([], { day: "numeric", month: "short" })},{" "}
          {created.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </small>
      </span>
    </div>
  );
}

function formatLength(m: number) {
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.round(m / 60)} h`;
  return `${Math.round(m / 1440)} d`;
}

function EvidenceChips({
  items,
  onRemove,
  busy,
}: {
  items: NonNullable<ModBotCase["evidence"]>;
  onRemove?: (i: number) => void;
  busy?: boolean;
}) {
  return (
    <div className="modcase-evidence">
      {items.map((e, i) => (
        <span key={`${e.name}${i}`} className="mp-evidence-chip">
          <Paperclip size={12} />
          <a href={e.url} target="_blank" rel="noreferrer">
            {e.name}
          </a>
          {onRemove && (
            <button
              type="button"
              aria-label={`Remove ${e.name}`}
              disabled={busy}
              onClick={() => onRemove(i)}
            >
              <X size={12} />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

function CaseCard({ c, focused }: { c: ModBotCase; focused: boolean }) {
  const save = useServerFn(updateMyModCase);
  const client = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState("");
  const [note, setNote] = useState(c.moderator_note ?? "");
  const act = useMutation({
    mutationFn: (v: Omit<Parameters<typeof save>[0]["data"], "id">) =>
      save({ data: { id: c.id, ...v } }),
    onSuccess: async (_r, v) => {
      await client.invalidateQueries({ queryKey: ["my-mod-cases"] });
      if (v.link) setLink("");
      if (v.send) toast.success("Sent back to the reviewers.");
    },
    onError: (e) => toast.error(e.message),
  });
  const open = c.review_status === "pending" || c.review_status === "changes_requested";
  const evidence = c.evidence ?? [];

  return (
    <GlassCard
      id={`case-${c.id}`}
      className={`mp-card is-${needsMe(c) ? "needs_evidence" : (c.review_status ?? "none")} ${focused ? "is-focused" : ""} rounded-[20px]`}
    >
      <CaseHead c={c} />
      <div className="mp-card-body">
        <p className={`mp-reason ${c.reason ? "" : "is-empty"}`}>
          {c.reason ?? "No reason was given."}
        </p>
        {c.review_status === "changes_requested" && c.review_note && (
          <div className="mp-quote is-theirs">
            <span className="mp-quote-label">
              {c.reviewer_name ?? "A reviewer"} asked for changes
            </span>
            <p>{c.review_note}</p>
          </div>
        )}
        {(c.review_status === "approved" || c.review_status === "declined") && (
          <div className="mp-outcome-box">
            <span>
              {STATUS[c.review_status][0]} by <strong>{c.reviewer_name ?? "a reviewer"}</strong>
              {c.reviewed_at ? `, ${timeAgo(c.reviewed_at)}` : ""}
              {c.review_note ? `: "${c.review_note}"` : ""}
              {c.undo_result ? ` ${c.undo_result}` : ""}
            </span>
          </div>
        )}
        {evidence.length > 0 && (
          <EvidenceChips
            items={evidence}
            busy={act.isPending}
            {...(open ? { onRemove: (i: number) => act.mutate({ remove: i }) } : {})}
          />
        )}
        {open && (
          <div className="mp-evidence-add">
            <input
              ref={fileRef}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                if (file.size > 8 * 1048576) {
                  toast.error("Pick a file under 8 MB.");
                  return;
                }
                act.mutate({ file: { name: file.name, dataUrl: await readFile(file) } });
              }}
            />
            <GlassButton material="clear"
              type="button"
              className="mp-btn is-outline"
              disabled={act.isPending}
              onClick={() => fileRef.current?.click()}
            >
              <ImageUp size={14} /> {act.isPending ? "Saving…" : "Upload screenshot or clip"}
            </GlassButton>
            <form
              className="mp-link-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (link.trim()) act.mutate({ link: link.trim() });
              }}
            >
              <Paperclip size={14} />
              <input
                value={link}
                placeholder="Or paste a link (YouTube, Medal, Imgur…)"
                aria-label="Evidence link"
                onChange={(e) => setLink(e.target.value)}
              />
              <GlassButton material="clear" type="submit" className="mp-btn is-ghost" disabled={!link.trim() || act.isPending}>
                Add
              </GlassButton>
            </form>
            <textarea
              className="mp-note"
              rows={2}
              maxLength={1000}
              value={note}
              placeholder="Anything the reviewer should know (optional)"
              onChange={(e) => setNote(e.target.value)}
              onBlur={() => {
                if (note.trim() !== (c.moderator_note ?? "")) act.mutate({ note: note.trim() });
              }}
            />
          </div>
        )}
      </div>
      {c.review_status === "changes_requested" && (
        <div className="mp-card-foot">
          <span className="mp-foot-hint">Fixed it? Send it back so a reviewer can look again.</span>
          <div className="mp-card-actions">
            <GlassButton material="tinted"
              type="button"
              className="mp-btn is-primary"
              disabled={act.isPending}
              onClick={() => act.mutate({ note: note.trim(), send: true })}
            >
              <Send size={14} /> Send back for review
            </GlassButton>
          </div>
        </div>
      )}
    </GlassCard>
  );
}

/** A case in the review queue: the evidence and the three decisions. */
function ReviewCard({ c, focused }: { c: ReviewCase; focused: boolean }) {
  const review = useServerFn(reviewModCase);
  const client = useQueryClient();
  const [asking, setAsking] = useState<"changes" | "decline" | null>(null);
  const [note, setNote] = useState("");
  const act = useMutation({
    mutationFn: (v: { decision: "approve" | "changes" | "decline"; note?: string }) =>
      review({ data: { id: c.id, ...v } }),
    onSuccess: async (_r, v) => {
      await client.invalidateQueries({ queryKey: ["mod-review-queue"] });
      await client.invalidateQueries({ queryKey: ["mod-cases"] });
      toast.success(
        v.decision === "approve"
          ? "Approved."
          : v.decision === "changes"
            ? "Sent back to the moderator."
            : "Declined. The bot is undoing it.",
      );
    },
    onError: (e) => toast.error(e.message),
  });
  const evidence = c.evidence ?? [];
  const pending = c.review_status === "pending";

  return (
    <GlassCard
      id={`case-${c.id}`}
      className={`mp-card is-${c.review_status ?? "none"} ${focused ? "is-focused" : ""} rounded-[20px]`}
    >
      <CaseHead c={c} />
      <div className="mp-card-body">
        <p className={`mp-reason ${c.reason ? "" : "is-empty"}`}>
          {c.reason ?? "No reason was given."}
        </p>
        {evidence.length ? (
          <EvidenceChips items={evidence} />
        ) : (
          c.review_status && <p className="mp-foot-hint">No evidence yet.</p>
        )}
        {c.moderator_note && (
          <div className="mp-quote">
            <span className="mp-quote-label">Moderator's note</span>
            <p>{c.moderator_note}</p>
          </div>
        )}
        {(c.review_status === "approved" || c.review_status === "declined") && (
          <div className="mp-outcome-box">
            <span>
              {STATUS[c.review_status][0]} by <strong>{c.reviewer_name ?? "a reviewer"}</strong>
              {c.reviewed_at ? `, ${timeAgo(c.reviewed_at)}` : ""}
              {c.review_note ? `: "${c.review_note}"` : ""}
            </span>
          </div>
        )}
        {asking && (
          <textarea
            className="mp-note"
            rows={2}
            maxLength={500}
            autoFocus
            value={note}
            placeholder={
              asking === "changes" ? "What should they change?" : "Why? The moderator sees this."
            }
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </div>

      {c.review_status === "changes_requested" && (
        <div className="mp-card-foot">
          <span className="mp-foot-hint">Waiting for the moderator to update it.</span>
        </div>
      )}
      {pending && (
        <div className="mp-card-foot">
          <span className="mp-foot-hint">
            {asking === "changes"
              ? "The moderator gets your note and can update the case."
              : asking === "decline"
                ? "Declining undoes it in Discord."
                : c.mine
                  ? "This is your own case. Approve keeps it. Decline undoes it in Discord."
                  : "Approve keeps it. Decline undoes it in Discord."}
          </span>
          <div className="mp-card-actions">
            {asking ? (
              <>
                <GlassButton material="clear"
                  type="button"
                  className="mp-btn is-outline"
                  onClick={() => {
                    setAsking(null);
                    setNote("");
                  }}
                >
                  Cancel
                </GlassButton>
                <GlassButton material="tinted"
                  type="button"
                  className={`mp-btn ${asking === "decline" ? "is-outline is-danger" : "is-primary"}`}
                  disabled={act.isPending || (asking === "changes" && !note.trim())}
                  onClick={() =>
                    act.mutate(
                      note.trim() ? { decision: asking, note: note.trim() } : { decision: asking },
                    )
                  }
                >
                  {asking === "changes" ? "Send back" : "Decline and undo"}
                </GlassButton>
              </>
            ) : (
              <>
                <GlassButton material="tinted"
                  type="button"
                  className="mp-btn is-outline is-danger"
                  disabled={act.isPending}
                  onClick={() => setAsking("decline")}
                >
                  <X size={14} /> Decline
                </GlassButton>
                <GlassButton material="clear"
                  type="button"
                  className="mp-btn is-outline"
                  disabled={act.isPending}
                  onClick={() => setAsking("changes")}
                >
                  <MessageSquareWarning size={14} /> Changes
                </GlassButton>
                <GlassButton material="tinted"
                  type="button"
                  className="mp-btn is-primary"
                  disabled={act.isPending}
                  onClick={() => act.mutate({ decision: "approve" })}
                >
                  <BadgeCheck size={14} /> Approve
                </GlassButton>
              </>
            )}
          </div>
        </div>
      )}
    </GlassCard>
  );
}
