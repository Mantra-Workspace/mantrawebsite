import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ClipboardCheck,
  Paperclip,
  Search,
  Send,
  ShieldCheck,
  Upload,
  UserSearch,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { Empty, ErrorNote, PageHeader, Spinner, timeAgo } from "@/components/mantra/ui";
import {
  listMyModCases,
  listReviewQueue,
  reviewModCase,
  searchModHistory,
  updateMyModCase,
  type ModBotCase,
  type ReviewCase,
  type ReviewStatus,
} from "@/lib/mantra/modbot.functions";

// Mantra Moderation portal, laid out like a workspace's Moderation portal:
//   My actions      a moderator's own cases; the bot DMs a link here to add evidence
//   Review queue    reviewers approve, ask for changes or decline (declining undoes it)
//   Player history  every case for one member, for reviewers

export const Route = createFileRoute("/mod-cases")({
  head: () => ({
    meta: [{ title: "Moderation portal | Mantra" }, { name: "robots", content: "noindex" }],
  }),
  validateSearch: (s: Record<string, unknown>): { case?: string; view?: View } => ({
    ...(typeof s["case"] === "string" ? { case: s["case"] } : {}),
    ...(s["view"] === "review" || s["view"] === "history" ? { view: s["view"] } : {}),
  }),
  component: ModCasesPage,
});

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

type View = "mine" | "review" | "history";

function ModCasesPage() {
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const focus = search.case;
  const load = useServerFn(listMyModCases);
  const q = useQuery({
    queryKey: ["my-mod-cases", user?.id],
    queryFn: () => load(),
    enabled: !!user,
  });
  const loadQueue = useServerFn(listReviewQueue);
  const queue = useQuery({
    queryKey: ["mod-review-queue", user?.id],
    queryFn: () => loadQueue(),
    enabled: !!user,
    refetchInterval: 30000,
  });
  useEffect(() => {
    if (ready && !user)
      void navigate({
        to: "/auth",
        search: { next: `/mod-cases${focus ? `?case=${focus}` : ""}` },
      });
  }, [ready, user, navigate, focus]);

  const cases = q.data?.cases ?? [];
  const queued = useMemo(() => queue.data?.cases ?? [], [queue.data]);
  const reviewer = !!queue.data?.reviewer;
  // A Case link from Discord opens the page the case is on.
  const inQueue = !!focus && queued.some((c) => c.id === focus && !c.mine);
  const view: View =
    search.view && (search.view === "mine" || reviewer) ? search.view : inQueue ? "review" : "mine";
  const go = (v: View) =>
    void navigate({ to: "/mod-cases", search: v === "mine" ? {} : { view: v }, replace: true });
  useEffect(() => {
    if (focus && (q.data || queue.data))
      document.getElementById(`case-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus, q.data, queue.data, view]);

  const todo = cases.filter(
    (c) =>
      c.review_status === "changes_requested" ||
      (c.review_status === "pending" && !(c.evidence ?? []).length),
  ).length;
  const waiting = queued.filter((c) => c.review_status === "pending" && !c.mine).length;
  const pages: { id: View; label: string; hint: string; icon: typeof Upload; badge: number }[] = [
    { id: "mine", label: "My actions", hint: "Add evidence", icon: Upload, badge: todo },
    ...(reviewer
      ? [
          {
            id: "review" as const,
            label: "Review queue",
            hint: "Approve or decline",
            icon: ClipboardCheck,
            badge: waiting,
          },
          {
            id: "history" as const,
            label: "Player history",
            hint: "Look anyone up",
            icon: UserSearch,
            badge: 0,
          },
        ]
      : []),
  ];
  const HEAD: Record<View, { title: string; text: string }> = {
    mine: {
      title: "My actions",
      text: "Punishments you gave with Mantra Moderation. Upload a screenshot or clip so they can be approved.",
    },
    review: {
      title: "Review queue",
      text: "Check the evidence on punishments. Approve keeps them, decline undoes them in Discord.",
    },
    history: {
      title: "Player history",
      text: "Everything that ever happened to a member in the servers you review.",
    },
  };

  return (
    <>
      <SiteNav />
      <div className="app">
        <aside className="side">
          <Link to="/" className="side-home">
            <ArrowLeft size={14} />
            <span>Mantra home</span>
          </Link>
          <div className="modportal-brand">
            <span className="modportal-icon">
              <ShieldCheck size={18} />
            </span>
            <span className="switcher-text">
              <strong>Mantra Moderation</strong>
              <small>{reviewer ? "Moderator, reviewer" : "Moderator"}</small>
            </span>
          </div>
          <nav className="side-nav">
            <span className="side-label">Moderation portal</span>
            {pages.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`side-item ${view === p.id ? "is-active" : ""}`}
                onClick={() => go(p.id)}
              >
                <p.icon size={17} />
                <span className="side-item-text">
                  <span>{p.label}</span>
                  <small>{p.hint}</small>
                </span>
                {p.badge > 0 && <span className="side-badge">{p.badge}</span>}
              </button>
            ))}
          </nav>
        </aside>
        <div className="app-main">
          <main className="app-content" key={view}>
            <div className="page">
              <PageHeader
                eyebrow="Mantra Moderation"
                title={HEAD[view].title}
                text={HEAD[view].text}
              />
              {!ready || (user && q.isPending) ? (
                <Spinner />
              ) : view === "review" ? (
                queue.error ? (
                  <ErrorNote error={queue.error} />
                ) : queued.length === 0 ? (
                  <Empty
                    icon={<ClipboardCheck size={22} />}
                    title="Nothing to review"
                    text="New cases show up here, and your reviewer role gets pinged in Discord."
                  />
                ) : (
                  <div className="modcase-list">
                    {queued.map((c) => (
                      <ReviewCard key={c.id} c={c} focused={c.id === focus} />
                    ))}
                  </div>
                )
              ) : view === "history" ? (
                <History />
              ) : q.error ? (
                <ErrorNote error={q.error} />
              ) : q.data && !q.data.linked ? (
                <Empty
                  icon={<ShieldCheck size={22} />}
                  title="No Discord account on this login"
                  text="Sign in with the Discord account you moderate with to see your actions."
                />
              ) : cases.length === 0 ? (
                <Empty
                  icon={<Upload size={22} />}
                  title="No actions yet"
                  text="When you punish someone with Mantra Moderation, it shows up here."
                />
              ) : (
                <div className="modcase-list">
                  {cases.map((c) => (
                    <CaseCard key={c.id} c={c} focused={c.id === focus} />
                  ))}
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    </>
  );
}

function History() {
  const find = useServerFn(searchModHistory);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const q = useQuery({
    queryKey: ["mod-history", query],
    queryFn: () => find({ data: { query } }),
    enabled: query.length >= 2,
  });
  return (
    <div className="modcase-list">
      <form
        className="modcase-search"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery(text.trim());
        }}
      >
        <Search size={15} />
        <input
          value={text}
          placeholder="Discord username or user ID"
          aria-label="Look a member up"
          onChange={(e) => setText(e.target.value)}
        />
        <button className="btn btn-light btn-sm" disabled={text.trim().length < 2}>
          Look up
        </button>
      </form>
      {!query ? null : q.isPending ? (
        <Spinner />
      ) : q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data?.length ? (
        <Empty
          icon={<UserSearch size={22} />}
          title="Nothing found"
          text="No cases for that member in the servers you review."
        />
      ) : (
        q.data.map((c) => <ReviewCard key={c.id} c={c} focused={false} />)
      )}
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
