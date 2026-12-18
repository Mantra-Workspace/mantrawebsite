import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Ban,
  CircleCheck,
  ClipboardCheck,
  Clock,
  Gavel,
  Paperclip,
  Search,
  Send,
  TriangleAlert,
  Upload,
  UserSearch,
  UserX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Empty, ErrorNote, Spinner, timeAgo } from "@/components/mantra/ui";
import { Select } from "@/components/mantra/controls";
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

// Mantra Moderation pages in the site Moderation portal (/admin), laid out like the
// matching pages in a workspace's Moderation portal:
//   My actions      your own cases; the bot DMs a link here to add evidence
//   Review queue    approve, ask for changes or decline (declining undoes it in Discord)
//   Player history  every case for one member
//   Cases           everything the bot did, with this week's numbers

const WORD: Record<string, string> = {
  warn: "Warned",
  timeout: "Timed out",
  kick: "Kicked",
  ban: "Banned",
  unban: "Unbanned",
  delete: "Message removed",
};
const STATUS: Record<ReviewStatus, { text: string; tone: string }> = {
  pending: { text: "Waiting for review", tone: "info" },
  changes_requested: { text: "Changes requested", tone: "warn" },
  approved: { text: "Approved", tone: "good" },
  declined: { text: "Declined and undone", tone: "bad" },
};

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

/** My actions: your own cases, with the same stat tiles as a workspace's My actions. */
export function MyActionsTab({ focus }: { focus?: string | undefined }) {
  const load = useServerFn(listMyModCases);
  const q = useQuery({ queryKey: ["my-mod-cases"], queryFn: () => load() });
  const [filter, setFilter] = useState<"all" | "needs" | "pending" | "approved" | "declined">(
    "all",
  );
  useScrollTo(focus, q.data);
  const cases = q.data?.cases ?? [];
  const tiles = [
    ["needs", "Needs evidence", cases.filter(needsMe).length],
    [
      "pending",
      "Waiting for review",
      cases.filter((c) => c.review_status === "pending" && !needsMe(c)).length,
    ],
    ["approved", "Approved", cases.filter((c) => c.review_status === "approved").length],
    ["declined", "Declined", cases.filter((c) => c.review_status === "declined").length],
  ] as const;
  const shown = cases.filter((c) =>
    filter === "all"
      ? true
      : filter === "needs"
        ? needsMe(c)
        : filter === "pending"
          ? c.review_status === "pending" && !needsMe(c)
          : c.review_status === filter,
  );
  return (
    <>
      <div className="stat-grid">
        {tiles.map(([id, label, n]) => (
          <button
            key={id}
            type="button"
            className={`stat ${filter === id ? "is-active" : ""}`}
            onClick={() => setFilter(filter === id ? "all" : id)}
          >
            <span className="stat-label">{label}</span>
            <strong>{q.data ? n : "–"}</strong>
          </button>
        ))}
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !q.data.linked ? (
        <div className="note note-info">
          <strong>Sign in with Discord</strong>
          <span>Your actions are matched to the Discord account you moderate with.</span>
        </div>
      ) : !shown.length ? (
        <Empty
          icon={<Upload size={22} />}
          title={filter === "all" ? "No punishments yet" : "Nothing here"}
          text={
            filter === "all"
              ? "When you warn, time out, kick or ban someone with Mantra Moderation, it shows up here for you to add evidence."
              : "Pick another tile to see the rest."
          }
        />
      ) : (
        <div className="modcase-list">
          {shown.map((c) => (
            <CaseCard key={c.id} c={c} focused={c.id === focus} />
          ))}
        </div>
      )}
    </>
  );
}

/** Review queue: ready, changes requested and decided, like a workspace's review queue. */
export function ReviewQueueTab({ focus }: { focus?: string | undefined }) {
  const load = useServerFn(listReviewQueue);
  const q = useQuery({
    queryKey: ["mod-review-queue"],
    queryFn: () => load(),
    refetchInterval: 30000,
  });
  const all = useMemo(() => q.data?.cases ?? [], [q.data]);
  const [tab, setTab] = useState<"ready" | "changes" | "decided">("ready");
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
  const shown = tab === "ready" ? ready : tab === "changes" ? changes : decided;
  return (
    <>
      <div className="segmented" role="tablist">
        {(
          [
            ["ready", "Ready for review", ready.filter((c) => !c.mine).length, ClipboardCheck],
            ["changes", "Changes requested", changes.length, Upload],
            ["decided", "Decided", 0, CircleCheck],
          ] as const
        ).map(([t, label, count, Icon]) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? "is-active" : ""}
            onClick={() => setTab(t)}
          >
            <Icon size={14} /> {label}
            {count ? <span className="tab-count">{count}</span> : null}
          </button>
        ))}
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !shown.length ? (
        <Empty
          icon={<Clock size={22} />}
          title={
            tab === "ready"
              ? "Queue clear"
              : tab === "changes"
                ? "Nothing on hold"
                : "Nothing decided yet"
          }
          text={
            tab === "ready"
              ? "Nothing is waiting for a decision right now."
              : tab === "changes"
                ? "Cases sent back to a moderator wait here until they update them."
                : "Approved and declined cases show up here."
          }
        />
      ) : (
        <div className="modcase-list">
          {shown.map((c) => (
            <ReviewCard key={c.id} c={c} focused={c.id === focus} />
          ))}
        </div>
      )}
    </>
  );
}

/** Player history: one search bar, every case for that member. */
export function PlayerHistoryTab() {
  const find = useServerFn(searchModHistory);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const q = useQuery({
    queryKey: ["mod-history", query],
    queryFn: () => find({ data: { query } }),
    enabled: query.length >= 2,
  });
  return (
    <>
      <form
        className="player-search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(input.trim());
        }}
      >
        <label className="ra-search">
          <Search size={15} />
          <input
            value={input}
            autoFocus
            placeholder="Discord username or Discord ID"
            aria-label="Look a member up"
            onChange={(e) => setInput(e.target.value)}
          />
        </label>
        <button className="btn btn-light" disabled={input.trim().length < 2}>
          Search
        </button>
      </form>
      {!query ? (
        <Empty
          icon={<UserSearch size={22} />}
          title="Look someone up"
          text="Type a Discord username, or paste a Discord ID."
        />
      ) : q.isPending ? (
        <Spinner />
      ) : q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data?.length ? (
        <Empty
          icon={<UserSearch size={22} />}
          title="Nothing found"
          text="No cases for that member in the servers you look after."
        />
      ) : (
        <div className="modcase-list">
          {q.data.map((c) => (
            <ReviewCard key={c.id} c={c} focused={false} />
          ))}
        </div>
      )}
    </>
  );
}

const KIND_LABEL = {
  warn: "Warnings",
  timeout: "Timeouts",
  kick: "Kicks",
  ban: "Bans",
  unban: "Unbans",
  delete: "Removed messages",
} as const;
type Kind = keyof typeof KIND_LABEL;

/** Cases: everything Mantra Moderation did, with this week's numbers, search and a type filter. */
export function CasesTab() {
  const load = useServerFn(listModCases);
  const q = useQuery({ queryKey: ["mod-cases"], queryFn: () => load(), refetchInterval: 30000 });
  const [text, setText] = useState("");
  const [type, setType] = useState<"all" | Kind>("all");
  const all = q.data ?? [];
  const week = Date.now() - 7 * 86400000;
  const count = (k: Kind) =>
    all.filter((c) => c.action === k && new Date(c.created_at).getTime() > week).length;
  const needle = text.trim().toLowerCase();
  const shown = all.filter(
    (c) =>
      (type === "all" || c.action === type) &&
      (!needle ||
        (c.user_name ?? "").toLowerCase().includes(needle) ||
        c.user_id.includes(needle) ||
        (c.reason ?? "").toLowerCase().includes(needle)),
  );
  return (
    <>
      <div className="stat-grid">
        {(
          [
            ["Warnings this week", count("warn"), TriangleAlert],
            ["Timeouts this week", count("timeout"), Clock],
            ["Kicks this week", count("kick"), UserX],
            ["Bans this week", count("ban"), Ban],
          ] as const
        ).map(([label, n, Icon]) => (
          <div key={label} className="stat">
            <span className="stat-label">
              <span className="ic ic-sm">
                <Icon size={15} />
              </span>
              {label}
            </span>
            <strong>{q.data ? n : "–"}</strong>
          </div>
        ))}
      </div>
      <div className="toolbar">
        <label className="search">
          <Search size={15} />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Search by name, Discord ID or reason…"
            aria-label="Search cases"
          />
        </label>
        <div className="toolbar-select">
          <Select
            size="sm"
            label="Filter by type"
            value={type}
            onChange={setType}
            options={[
              { value: "all" as const, label: "All types" },
              ...(Object.keys(KIND_LABEL) as Kind[]).map((k) => ({
                value: k,
                label: KIND_LABEL[k],
              })),
            ]}
          />
        </div>
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !shown.length ? (
        <Empty
          icon={<Gavel size={22} />}
          title={all.length ? "No cases match" : "No cases yet"}
          text={
            all.length
              ? "Try another search or type."
              : "Warnings, timeouts, kicks and bans from Mantra Moderation show up here."
          }
        />
      ) : (
        <div className="modcase-list">
          {shown.map((c) => (
            <ReviewCard key={c.id} c={c} focused={false} />
          ))}
        </div>
      )}
    </>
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
  const status = c.review_status ? STATUS[c.review_status] : null;
  const open = c.review_status === "pending" || c.review_status === "changes_requested";
  const evidence = c.evidence ?? [];

  return (
    <article id={`case-${c.id}`} className={`card modcase ${focused ? "is-focused" : ""}`}>
      <div className="modcase-head">
        <div className="list-grow">
          <strong>
            Case {c.number}: {WORD[c.action] ?? c.action} {c.user_name ?? c.user_id}
          </strong>
          <small>
            {c.reason ?? "No reason given"}, {timeAgo(c.created_at)}
          </small>
        </div>
        {status ? (
          <span className={`modcase-status tone-${status.tone}`}>{status.text}</span>
        ) : (
          <span className="modcase-status">No review</span>
        )}
      </div>

      {c.review_status === "changes_requested" && c.review_note && (
        <div className="note note-warn">
          <strong>{c.reviewer_name ?? "A reviewer"} asked for changes</strong>
          <span>{c.review_note}</span>
        </div>
      )}
      {(c.review_status === "approved" || c.review_status === "declined") && (
        <p className="muted">
          {status?.text} by {c.reviewer_name ?? "a reviewer"}
          {c.reviewed_at ? `, ${timeAgo(c.reviewed_at)}` : ""}
          {c.review_note ? `: "${c.review_note}"` : ""}
          {c.undo_result ? ` ${c.undo_result}` : ""}
        </p>
      )}

      {evidence.length > 0 && (
        <div className="modcase-evidence">
          {evidence.map((e, i) => (
            <span key={`${e.name}${i}`} className="chip">
              <a href={e.url} target="_blank" rel="noreferrer">
                {e.name}
              </a>
              {open && (
                <button
                  type="button"
                  aria-label={`Remove ${e.name}`}
                  disabled={act.isPending}
                  onClick={() => act.mutate({ remove: i })}
                >
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {open && (
        <div className="modcase-edit">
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
          <div className="modcase-row">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={act.isPending}
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={14} /> {act.isPending ? "Saving…" : "Upload screenshot or clip"}
            </button>
            <form
              className="evidence-link-form"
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
              <button className="btn btn-ghost btn-sm" disabled={!link.trim() || act.isPending}>
                Add
              </button>
            </form>
          </div>
          <textarea
            rows={2}
            maxLength={1000}
            value={note}
            placeholder="Anything the reviewer should know (optional)"
            onChange={(e) => setNote(e.target.value)}
            onBlur={() => {
              if (note.trim() !== (c.moderator_note ?? "")) act.mutate({ note: note.trim() });
            }}
          />
          {c.review_status === "changes_requested" && (
            <button
              type="button"
              className="btn btn-light btn-sm"
              disabled={act.isPending}
              onClick={() => act.mutate({ note: note.trim(), send: true })}
            >
              <Send size={14} /> Send back for review
            </button>
          )}
        </div>
      )}
    </article>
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
  const status = c.review_status ? STATUS[c.review_status] : null;
  const evidence = c.evidence ?? [];
  const pending = c.review_status === "pending";

  return (
    <article id={`case-${c.id}`} className={`card modcase ${focused ? "is-focused" : ""}`}>
      <div className="modcase-head">
        <div className="list-grow">
          <strong>
            Case {c.number}: {WORD[c.action] ?? c.action} {c.user_name ?? c.user_id}
          </strong>
          <small>
            {c.reason ?? "No reason given"}, by {c.moderator_name ?? "a moderator"} in {c.server},{" "}
            {timeAgo(c.created_at)}
          </small>
        </div>
        {status && <span className={`modcase-status tone-${status.tone}`}>{status.text}</span>}
      </div>

      {evidence.length ? (
        <div className="modcase-evidence">
          {evidence.map((e, i) => (
            <span key={`${e.name}${i}`} className="chip">
              <a href={e.url} target="_blank" rel="noreferrer">
                {e.name}
              </a>
            </span>
          ))}
        </div>
      ) : (
        <p className="muted">No evidence yet.</p>
      )}
      {c.moderator_note && <p className="muted">Moderator's note: {c.moderator_note}</p>}
      {c.review_status === "changes_requested" && (
        <p className="muted">Waiting for the moderator to update it.</p>
      )}

      {pending && c.mine && <p className="muted">This is your case, so someone else reviews it.</p>}
      {pending && !c.mine && (
        <div className="modcase-edit">
          {asking ? (
            <>
              <textarea
                rows={2}
                maxLength={500}
                autoFocus
                value={note}
                placeholder={
                  asking === "changes"
                    ? "What should they change?"
                    : "Why? The moderator sees this."
                }
                onChange={(e) => setNote(e.target.value)}
              />
              <div className="modcase-row">
                <button
                  type="button"
                  className={`btn btn-sm ${asking === "decline" ? "btn-danger" : "btn-light"}`}
                  disabled={act.isPending || (asking === "changes" && !note.trim())}
                  onClick={() =>
                    act.mutate(
                      note.trim() ? { decision: asking, note: note.trim() } : { decision: asking },
                    )
                  }
                >
                  {asking === "changes" ? "Send back" : "Decline and undo"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setAsking(null);
                    setNote("");
                  }}
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <div className="modcase-row">
              <button
                type="button"
                className="btn btn-light btn-sm"
                disabled={act.isPending}
                onClick={() => act.mutate({ decision: "approve" })}
              >
                Approve
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={act.isPending}
                onClick={() => setAsking("changes")}
              >
                Request changes
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm modcase-decline"
                disabled={act.isPending}
                onClick={() => setAsking("decline")}
              >
                Decline
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
