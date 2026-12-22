import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Check,
  ExternalLink,
  FileVideo,
  Link2,
  Paperclip,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { timeAgo } from "./ui";
import { asked } from "./blocks";
import { ActionPill, Face, StatusPill } from "./mod-kit";
import { addEvidence, decidePunishment, removeEvidence } from "@/lib/mantra/moderation.functions";
import type { AdonisLog, ReviewStatus } from "@/lib/mantra/types";

export const REVIEW_LABEL: Record<ReviewStatus, [string, string]> = {
  none: ["Logged", ""],
  needs_evidence: ["Needs evidence", "chip-pending"],
  pending: ["Waiting for review", "chip-shift"],
  approved: ["Approved", "chip-active"],
  declined: ["Declined", "chip-denied"],
};

const UNDO_COMMAND: Record<string, string> = {
  ban: "unban",
  pban: "unban",
  permban: "unban",
  serverban: "unban",
  tempban: "untimeban",
  timeban: "untimeban",
  gameban: "ungameban",
  mute: "unmute",
  silence: "unmute",
  jail: "unjail",
};

function readFile(file: File) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("That file couldn't be read."));
    r.readAsDataURL(file);
  });
}

/** One in-game punishment: who did what to whom, the evidence, and the decision. */
export function PunishmentCard({
  workspaceId,
  log,
  canEdit,
  canReview,
  invalidate,
  avatar,
}: {
  workspaceId: string;
  log: AdonisLog;
  /** The punished player's Roblox headshot, if the page looked it up. */
  avatar?: string | null | undefined;
  /** Can add or remove evidence (the moderator, or a reviewer). */
  canEdit: boolean;
  /** Can approve or decline. */
  canReview: boolean;
  /** Query keys to refresh after a change. */
  invalidate: unknown[][];
}) {
  const client = useQueryClient();
  const add = useServerFn(addEvidence);
  const remove = useServerFn(removeEvidence);
  const decide = useServerFn(decidePunishment);
  const fileRef = useRef<HTMLInputElement>(null);
  const [link, setLink] = useState("");
  const refresh = () => {
    for (const key of invalidate) void client.invalidateQueries({ queryKey: key });
  };
  const upload = useMutation({
    mutationFn: (v: { link?: string; file?: { name: string; dataUrl: string } }) =>
      add({ data: { id: workspaceId, logId: log.id, ...v } }),
    onSuccess: (r) => {
      toast.success(
        r.status === "pending" ? "Evidence added. It's now waiting for review." : "Evidence added.",
      );
      setLink("");
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });
  const drop = useMutation({
    mutationFn: (index: number) => remove({ data: { id: workspaceId, logId: log.id, index } }),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const decision = useMutation({
    mutationFn: (v: { decision: "approve" | "decline"; note?: string }) =>
      decide({ data: { id: workspaceId, logId: log.id, ...v } }),
    onSuccess: (r) => {
      toast.success(r.message);
      refresh();
    },
    onError: (e) => toast.error(e.message),
  });

  const status = log.review_status ?? "none";
  const open = status === "needs_evidence" || status === "pending";
  const evidence = log.evidence ?? [];
  const undo = UNDO_COMMAND[log.command];
  const created = new Date(log.created_at);

  return (
    <article className={`mp-card is-${status}`}>
      <div className="mp-card-head">
        <Face src={avatar} name={log.target_username} size={42} />
        <div className="mp-row-main">
          <div className="mp-row-title">
            <strong>{log.target_username ?? "Unknown player"}</strong>
            <ActionPill command={log.command} />
            {status !== "none" && <StatusPill status={status} />}
          </div>
          <small className="mp-meta">
            {log.target_user_id && <span>ID {log.target_user_id}</span>}
            <span>
              by {log.roblox_username}
              {log.roblox_rank != null ? ` (rank ${log.roblox_rank})` : ""}
            </span>
            {evidence.length > 0 && (
              <span>
                <Paperclip size={12} /> {evidence.length}{" "}
                {evidence.length === 1 ? "piece" : "pieces"} of evidence
              </span>
            )}
          </small>
        </div>
        <span className="mp-row-time" title={created.toLocaleString()}>
          {timeAgo(log.created_at)}
          <small>
            {created.toLocaleDateString([], { day: "numeric", month: "short" })},{" "}
            {created.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </small>
        </span>
      </div>

      <div className="mp-card-body">
        <p className={`mp-reason ${log.args ? "" : "is-empty"}`}>
          {log.args || "No reason was typed with the command."}
        </p>

        {(evidence.length > 0 || log.evidence_note) && (
          <div className="mp-evidence">
            {log.evidence_note && <p className="mp-evidence-note">{log.evidence_note}</p>}
            <div className="evidence-grid">
              {evidence.map((e, i) => (
                <div key={`${e.url}${i}`} className="evidence-item">
                  {e.kind === "link" ? (
                    <a href={e.url} target="_blank" rel="noreferrer" className="evidence-link">
                      <Link2 size={14} /> {e.name} <ExternalLink size={12} />
                    </a>
                  ) : e.type?.startsWith("video/") ? (
                    <a href={e.url} target="_blank" rel="noreferrer" className="evidence-thumb">
                      <FileVideo size={22} />
                      <span>{e.name}</span>
                    </a>
                  ) : (
                    <a href={e.url} target="_blank" rel="noreferrer" className="evidence-thumb">
                      <img src={e.url} alt={e.name} loading="lazy" />
                    </a>
                  )}
                  {canEdit && open && (
                    <button
                      type="button"
                      className="evidence-remove"
                      aria-label={`Remove ${e.name}`}
                      onClick={() => drop.mutate(i)}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {canEdit && open && (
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
                upload.mutate({ file: { name: file.name, dataUrl: await readFile(file) } });
              }}
            />
            <button
              type="button"
              className="mp-btn is-outline"
              disabled={upload.isPending}
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={14} /> {upload.isPending ? "Uploading…" : "Upload screenshot or clip"}
            </button>
            <form
              className="mp-link-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (link.trim()) upload.mutate({ link: link.trim() });
              }}
            >
              <Paperclip size={14} />
              <input
                value={link}
                placeholder="Or paste a link (YouTube, Medal, Imgur…)"
                aria-label="Evidence link"
                onChange={(e) => setLink(e.target.value)}
              />
              <button className="mp-btn is-ghost" disabled={!link.trim() || upload.isPending}>
                Add
              </button>
            </form>
          </div>
        )}

        {(log.reviewed_by_name || (log.reversal_status && log.reversal_status !== "none")) && (
          <div className="mp-outcome-box">
            {log.reviewed_by_name && (
              <span>
                {status === "approved" ? "Approved" : "Declined"} by{" "}
                <strong>{log.reviewed_by_name}</strong>
                {log.reviewed_at ? `, ${timeAgo(log.reviewed_at)}` : ""}
                {log.review_note ? `: "${log.review_note}"` : ""}
              </span>
            )}
            {log.reversal_status === "queued" && (
              <span className="muted">
                <RotateCcw size={13} /> Waiting for a game server to undo it (within a minute of
                someone being online).
              </span>
            )}
            {log.reversal_status === "done" && (
              <span className="ok">
                <Check size={13} /> Undone in the game. {log.reversal_result}
              </span>
            )}
            {log.reversal_status === "failed" && (
              <span className="bad">
                Couldn't undo it automatically ({log.reversal_result}). Run{" "}
                <code>
                  :{undo ?? "unban"} {log.target_username}
                </code>{" "}
                in the game.
              </span>
            )}
            {log.reversal_status === "not_needed" && (
              <span className="muted">Nothing to undo in the game for a :{log.command}.</span>
            )}
          </div>
        )}
      </div>

      {canReview && open && (
        <div className="mp-card-foot">
          <span className="mp-foot-hint">
            {status === "needs_evidence"
              ? `Waiting for evidence from ${log.roblox_username}. You can still decline it.`
              : "Approve keeps it. Decline undoes it in the game."}
          </span>
          <div className="mp-card-actions">
            <button
              type="button"
              className="mp-btn is-outline is-danger"
              disabled={decision.isPending}
              onClick={() =>
                void asked("Decline this punishment?", {
                  body: undo
                    ? `It gets undone in the game (:${undo} ${log.target_username ?? ""}). Tell the moderator why.`
                    : "It's marked as declined. Tell the moderator why.",
                  kind: "decline",
                  about: {
                    label: `:${log.command} by ${log.roblox_username}`,
                    text: log.target_username ?? "Unknown player",
                  },
                  confirmLabel: "Decline and undo",
                  danger: true,
                  input: { placeholder: "Why? (optional)", multiline: true, maxLength: 500 },
                }).then((note) => note !== null && decision.mutate({ decision: "decline", note }))
              }
            >
              <X size={14} /> Decline
            </button>
            <button
              type="button"
              className="mp-btn is-primary"
              disabled={decision.isPending || !evidence.length}
              title={evidence.length ? undefined : "Needs evidence first"}
              onClick={() =>
                void asked("Approve this punishment?", {
                  body: "It stays in place. Add a note if you like.",
                  kind: "approve",
                  about: {
                    label: `:${log.command} by ${log.roblox_username}`,
                    text: log.target_username ?? "Unknown player",
                  },
                  confirmLabel: "Approve",
                  input: { placeholder: "Note (optional)", maxLength: 500 },
                }).then((note) => note !== null && decision.mutate({ decision: "approve", note }))
              }
            >
              <Check size={14} /> Approve
            </button>
          </div>
        </div>
      )}
    </article>
  );
}
