import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, Flag as FlagIcon, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import { Empty, ErrorNote, Spinner, Toggle, timeAgo } from "./ui";
import { listFlags, reviewFlag, type Flag } from "@/lib/mantra/site.functions";
import { useUpdateWorkspace } from "@/lib/mantra/hooks";
import type { WorkspaceSummary } from "@/lib/mantra/types";
import { useSiteRanks } from "./team-ranks";
import { asked, confirmed } from "./blocks";

const kindLabel: Record<string, string> = {
  wall_post: "Wall post",
  document: "Document",
  mass_action: "Mass bans or kicks",
  ticket: "Support ticket",
  workspace: "Workspace",
  user: "User",
};

/** Review queue for flags. scope "workspace" = a workspace's managers; "site" = Mantra moderators. */
export function FlagQueue({
  scope,
  workspaceId,
  renderExtra,
}: {
  scope: "workspace" | "site";
  workspaceId?: string;
  renderExtra?: (f: Flag) => React.ReactNode;
}) {
  const load = useServerFn(listFlags);
  const review = useServerFn(reviewFlag);
  const client = useQueryClient();
  const { can } = useSiteRanks();
  // Junior Moderators see Mantra's own flags, but a Moderator decides on them.
  const decides = scope === "workspace" || can("decide");
  const [status, setStatus] = useState<"open" | "resolved" | "dismissed" | "all">("open");
  const key = ["flags", scope, workspaceId ?? "all", status];
  const q = useQuery({
    queryKey: key,
    queryFn: () => load({ data: { scope, status, ...(workspaceId ? { workspaceId } : {}) } }),
    refetchInterval: 30000,
  });
  const act = useMutation({
    mutationFn: (v: { id: string; status: "open" | "resolved" | "dismissed"; note?: string }) =>
      review({ data: v }),
    onSuccess: (_r, v) => {
      toast.success(
        v.status === "resolved"
          ? "Marked as handled."
          : v.status === "dismissed"
            ? "Dismissed."
            : "Reopened.",
      );
      client.invalidateQueries({ queryKey: ["flags"] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="page-wide">
      <div className="segmented" role="tablist">
        {(["open", "resolved", "dismissed", "all"] as const).map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={status === s}
            className={status === s ? "is-active" : ""}
            onClick={() => setStatus(s)}
          >
            {s === "open"
              ? "Needs review"
              : s === "resolved"
                ? "Handled"
                : s === "dismissed"
                  ? "Dismissed"
                  : "All"}
          </button>
        ))}
      </div>
      {q.error ? (
        <ErrorNote error={q.error} />
      ) : !q.data ? (
        <Spinner />
      ) : !q.data.length ? (
        <Empty
          icon={<FlagIcon size={22} />}
          title={status === "open" ? "Nothing to review" : "Nothing here"}
          text={
            status === "open"
              ? "Flags and reports that need a look show up here."
              : "Try another filter."
          }
        />
      ) : (
        <div className="card list">
          {q.data.map((f) => (
            <div key={f.id} className="list-row flag-row">
              <span className={`ic ic-sm ${f.severity === "high" ? "ic-peach" : ""}`}>
                {f.source === "auto" ? <ShieldAlert size={15} /> : <FlagIcon size={15} />}
              </span>
              <div className="list-grow">
                <div>
                  <strong>{f.target_label}</strong>{" "}
                  <span className="chip">{kindLabel[f.kind] ?? f.kind}</span>{" "}
                  <span
                    className={`chip ${f.severity === "high" ? "chip-denied" : f.severity === "medium" ? "chip-pending" : ""}`}
                  >
                    {f.severity}
                  </span>
                </div>
                <small>
                  #{f.number}, {f.source === "auto" ? "Auto flag" : "Report"}, {f.reason}
                  {f.resolution_note ? `, Note: ${f.resolution_note}` : ""}
                </small>
                {renderExtra?.(f)}
              </div>
              <small className="muted hide-sm">{timeAgo(f.created_at)}</small>
              {!decides ? null : f.status === "open" ? (
                <>
                  <button
                    className="btn btn-light btn-sm"
                    disabled={act.isPending}
                    onClick={() =>
                      void asked("What did you do?", {
                        body: "Optional. A short note for the record.",
                        kind: "handled",
                        about: { label: f.target_label, text: f.reason },
                        confirmLabel: "Mark handled",
                        input: { placeholder: "For example: removed the post", multiline: true },
                      }).then((note) => {
                        if (note === null) return;
                        act.mutate({ id: f.id, status: "resolved", ...(note ? { note } : {}) });
                      })
                    }
                  >
                    <Check size={14} /> Handled
                  </button>
                  <button
                    className="icon-btn"
                    aria-label="Dismiss"
                    title="Dismiss"
                    disabled={act.isPending}
                    onClick={() =>
                      void confirmed("Dismiss this flag?", {
                        body: "Nothing happens to them. You can reopen it later.",
                        kind: "dismiss",
                        about: { label: f.target_label, text: f.reason },
                        confirmLabel: "Dismiss",
                      }).then((ok) => ok && act.mutate({ id: f.id, status: "dismissed" }))
                    }
                  >
                    <X size={15} />
                  </button>
                </>
              ) : (
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => act.mutate({ id: f.id, status: "open" })}
                >
                  Reopen
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Pro: auto-flag switch and the workspace's own words to watch for. */
export function AutoFlagSettings({ ws, allowed }: { ws: WorkspaceSummary; allowed: boolean }) {
  const update = useUpdateWorkspace(ws.id);
  const [words, setWords] = useState((ws.flag_words ?? []).join(", "));
  return (
    <section className="card section-card">
      <div className="card-head">
        <div>
          <h2>Auto flag {!allowed && <span className="chip chip-plan">Pro</span>}</h2>
          <p>
            Flags wall posts and documents with scam links or your own words, and moderators who ban
            or kick 5+ people in 10 minutes.
          </p>
        </div>
        <Toggle
          label="Auto flag"
          checked={ws.auto_flag_enabled}
          disabled={!allowed}
          onChange={(v) => update.mutate({ auto_flag_enabled: v })}
        />
      </div>
      <form
        className="bind-form"
        onSubmit={(e) => {
          e.preventDefault();
          const list = words
            .split(",")
            .map((w) => w.trim())
            .filter((w) => w.length >= 2)
            .slice(0, 50);
          update.mutate({ flag_words: list });
        }}
      >
        <input
          aria-label="Words to flag"
          placeholder="Extra words to watch for, separated by commas"
          value={words}
          disabled={!allowed}
          onChange={(e) => setWords(e.target.value)}
        />
        <button className="btn btn-outline btn-sm" disabled={!allowed || update.isPending}>
          Save words
        </button>
      </form>
    </section>
  );
}
