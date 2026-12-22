import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { ArrowRight, Check, Scale, X } from "lucide-react";
import { toast } from "sonner";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { useMantraAuth } from "@/components/mantra/auth-context";
import { Empty, ErrorNote, Field, Modal, Spinner, timeAgo } from "@/components/mantra/ui";
import { myPunishments, submitAppeal } from "@/lib/mantra/moderation.functions";
import type { Appeal } from "@/lib/mantra/types";

// For players: everything groups on Mantra did to your Roblox or Discord account, and a way
// to appeal it. You don't need to be in their workspace.

export const Route = createFileRoute("/appeal")({
  head: () => ({
    meta: [
      { title: "Mantra Appeal a punishment" },
      {
        name: "description",
        content: "See actions taken against your Roblox or Discord account and appeal them.",
      },
    ],
  }),
  component: AppealPage,
});

type Target = {
  workspaceId: string;
  workspaceName: string;
  adonisLogId?: number;
  modCaseId?: string;
  label: string;
};

function AppealPage() {
  const { user, ready } = useMantraAuth();
  const load = useServerFn(myPunishments);
  const q = useQuery({
    queryKey: ["my-punishments", user?.id],
    queryFn: () => load(),
    enabled: !!user,
  });
  const [target, setTarget] = useState<Target | null>(null);
  const d = q.data;
  const appealFor = (kind: "game" | "discord", id: number | string): Appeal | undefined =>
    d?.appeals.find((a) => (kind === "game" ? a.adonis_log_id === id : a.mod_case_id === id));

  return (
    <div className="site">
      <SiteNav />
      <main className="dash-main appeal-page">
        <header className="page-header">
          <div>
            <span className="eyebrow">Appeals</span>
            <h1>Think a punishment was wrong?</h1>
            <p>
              Here's everything groups using Mantra did to your Roblox and Discord accounts. Pick
              one to ask for a second look. Their reviewers decide, and you'll get a notification.
            </p>
          </div>
        </header>
        {!ready ? (
          <Spinner />
        ) : !user ? (
          <section className="card join-card">
            <span className="join-icon">
              <Scale size={22} />
            </span>
            <h2>Log in to see your punishments</h2>
            <p className="muted">
              Use the same Roblox and Discord accounts that were punished. That's how we know
              they're yours.
            </p>
            <Link to="/auth" search={{ next: "/appeal" }} className="btn btn-light btn-block">
              Log in <ArrowRight size={15} />
            </Link>
          </section>
        ) : q.error ? (
          <ErrorNote error={q.error} />
        ) : !d ? (
          <Spinner />
        ) : !d.game.length && !d.discord.length ? (
          <Empty
            icon={<Check size={22} />}
            title="Nothing on your record"
            text="No group using Mantra has punished your Roblox or Discord account."
          />
        ) : (
          d.workspaces.map((w) => {
            const game = d.game.filter((g) => g.workspace_id === w.id);
            const discord = d.discord.filter((c) => c.workspace_id === w.id);
            if (!game.length && !discord.length) return null;
            return (
              <section key={w.id} className="card section-card">
                <div className="card-head">
                  <div className="appeal-ws">
                    {w.icon ? (
                      <img src={w.icon} alt="" />
                    ) : (
                      <span className="punish-avatar">{w.name.slice(0, 1)}</span>
                    )}
                    <div>
                      <h2>{w.name}</h2>
                      <p>
                        {w.open
                          ? (w.message ?? "This group takes appeals on Mantra.")
                          : "This group doesn't take appeals on Mantra. Contact them directly."}
                      </p>
                    </div>
                  </div>
                </div>
                <div className="list">
                  {game.map((g) => (
                    <Row
                      key={`g${g.id}`}
                      title={`In game: :${g.command}`}
                      detail={`${g.args ?? ""}${g.moderator ? `, by ${g.moderator}` : ""}`}
                      when={g.created_at}
                      appeal={appealFor("game", g.id)}
                      canAppeal={w.open}
                      onAppeal={() =>
                        setTarget({
                          workspaceId: w.id,
                          workspaceName: w.name,
                          adonisLogId: g.id,
                          label: `:${g.command}`,
                        })
                      }
                    />
                  ))}
                  {discord.map((c) => (
                    <Row
                      key={`d${c.id}`}
                      title={`Discord: ${c.kind} (case #${c.number})`}
                      detail={c.reason}
                      when={c.created_at}
                      appeal={appealFor("discord", c.id)}
                      canAppeal={w.open}
                      onAppeal={() =>
                        setTarget({
                          workspaceId: w.id,
                          workspaceName: w.name,
                          modCaseId: c.id,
                          label: `Discord ${c.kind}`,
                        })
                      }
                    />
                  ))}
                </div>
              </section>
            );
          })
        )}
      </main>
      <SiteFooter />
      <AppealModal target={target} onClose={() => setTarget(null)} />
    </div>
  );
}

function Row({
  title,
  detail,
  when,
  appeal,
  canAppeal,
  onAppeal,
}: {
  title: string;
  detail: string;
  when: string;
  appeal: Appeal | undefined;
  canAppeal: boolean;
  onAppeal: () => void;
}) {
  return (
    <div className="list-row list-top">
      <div className="list-grow">
        <strong>{title}</strong>
        <small>
          {detail} {timeAgo(when)}
        </small>
        {appeal?.decision_note && <small>Their note: "{appeal.decision_note}"</small>}
      </div>
      {appeal?.status === "pending" ? (
        <span className="chip chip-pending">Appeal waiting</span>
      ) : appeal?.status === "accepted" ? (
        <span className="chip chip-active">
          <Check size={11} /> Appeal accepted
        </span>
      ) : appeal?.status === "declined" ? (
        <span className="chip chip-denied">
          <X size={11} /> Appeal declined
        </span>
      ) : canAppeal ? (
        <button className="btn btn-light btn-sm" onClick={onAppeal}>
          Appeal
        </button>
      ) : null}
    </div>
  );
}

function AppealModal({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const submit = useServerFn(submitAppeal);
  const client = useQueryClient();
  const [reason, setReason] = useState("");
  const run = useMutation({
    mutationFn: () =>
      submit({
        data: {
          workspaceId: target!.workspaceId,
          ...(target!.adonisLogId ? { adonisLogId: target!.adonisLogId } : {}),
          ...(target!.modCaseId ? { modCaseId: target!.modCaseId } : {}),
          reason,
        },
      }),
    onSuccess: () => {
      toast.success("Appeal sent. You'll get a notification when they decide.");
      setReason("");
      onClose();
      void client.invalidateQueries({ queryKey: ["my-punishments"] });
    },
  });
  return (
    <Modal
      open={!!target}
      onClose={onClose}
      pill={
        <>
          <Scale size={16} /> Appeal
        </>
      }
      title={`Appeal ${target?.label ?? ""}`}
      description={target ? `To ${target.workspaceName}'s reviewers.` : undefined}
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate();
        }}
      >
        <Field
          label="Why should it be undone?"
          hint="Be honest and specific. 10 characters at least."
        >
          <textarea
            rows={6}
            value={reason}
            minLength={10}
            maxLength={2000}
            required
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        {run.error && <ErrorNote error={run.error} />}
        <div className="form-actions">
          <button className="btn btn-light" disabled={run.isPending || reason.trim().length < 10}>
            {run.isPending ? "Sending…" : "Send appeal"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
