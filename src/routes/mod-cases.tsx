import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { Paperclip, Send, ShieldCheck, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { Empty, ErrorNote, Spinner, timeAgo } from "@/components/mantra/ui";
import {
  listMyModCases,
  updateMyModCase,
  type ModBotCase,
  type ReviewStatus,
} from "@/lib/mantra/modbot.functions";

// Mantra Moderation: a moderator's own cases. The bot DMs a link here after every
// punishment so the moderator can add evidence for the reviewers.

export const Route = createFileRoute("/mod-cases")({
  head: () => ({
    meta: [{ title: "Your cases | Mantra" }, { name: "robots", content: "noindex" }],
  }),
  validateSearch: (s: Record<string, unknown>): { case?: string } =>
    typeof s["case"] === "string" ? { case: s["case"] } : {},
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

function ModCasesPage() {
  const { user, ready } = useMantraAuth();
  const navigate = useNavigate();
  const focus = Route.useSearch().case;
  const load = useServerFn(listMyModCases);
  const q = useQuery({
    queryKey: ["my-mod-cases", user?.id],
    queryFn: () => load(),
    enabled: !!user,
  });
  useEffect(() => {
    if (ready && !user)
      void navigate({
        to: "/auth",
        search: { next: `/mod-cases${focus ? `?case=${focus}` : ""}` },
      });
  }, [ready, user, navigate, focus]);
  useEffect(() => {
    if (focus && q.data)
      document.getElementById(`case-${focus}`)?.scrollIntoView({ block: "center" });
  }, [focus, q.data]);

  const cases = q.data?.cases ?? [];
  const todo = cases.filter(
    (c) =>
      c.review_status === "changes_requested" ||
      (c.review_status === "pending" && !(c.evidence ?? []).length),
  ).length;

  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main">
        <div className="portal-title">
          <span className="eyebrow">Mantra Moderation</span>
          <h1>Your cases</h1>
          <p className="muted">
            Punishments you gave with Mantra Moderation. Add a screenshot or clip so a reviewer can
            approve them.
            {todo ? ` ${todo} need${todo === 1 ? "s" : ""} something from you.` : ""}
          </p>
        </div>
        {!ready || (user && q.isPending) ? (
          <Spinner />
        ) : q.error ? (
          <ErrorNote error={q.error} />
        ) : q.data && !q.data.linked ? (
          <Empty
            icon={<ShieldCheck size={22} />}
            title="No Discord account on this login"
            text="Sign in with the Discord account you moderate with to see your cases."
          />
        ) : cases.length === 0 ? (
          <Empty
            icon={<ShieldCheck size={22} />}
            title="No cases yet"
            text="When you punish someone with Mantra Moderation, it shows up here."
          />
        ) : (
          <div className="modcase-list">
            {cases.map((c) => (
              <CaseCard key={c.id} c={c} focused={c.id === focus} />
            ))}
          </div>
        )}
        <p className="field-hint">
          <Link to="/dashboard">Back to your workspaces</Link>
        </p>
      </main>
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
            Case #{c.number} · {WORD[c.action] ?? c.action} {c.user_name ?? c.user_id}
          </strong>
          <small>
            {c.reason ?? "No reason given"} · {timeAgo(c.created_at)}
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
