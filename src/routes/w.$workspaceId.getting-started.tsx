import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, ScrollText } from "lucide-react";
import { Empty, ErrorNote, PageHeader, Spinner } from "@/components/mantra/ui";
import { AgreeSheet } from "@/components/mantra/agree-sheet";
import { RulesSheet, useChecklist, useRules } from "@/components/mantra/onboarding";
import { useWorkspace } from "@/lib/mantra/hooks";
import { agreeToGuide, type ChecklistStep } from "@/lib/mantra/onboarding.functions";

export const Route = createFileRoute("/w/$workspaceId/getting-started")({
  head: () => ({
    meta: [{ title: "Mantra Getting started" }, { name: "robots", content: "noindex" }],
  }),
  component: GettingStarted,
});

const day = (iso: string) =>
  new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });

function GettingStarted() {
  const { workspaceId } = Route.useParams();
  const ws = useWorkspace(workspaceId).data;
  const rules = useRules(workspaceId);
  const q = useChecklist(workspaceId);
  const client = useQueryClient();
  const agree = useServerFn(agreeToGuide);
  const [reading, setReading] = useState<ChecklistStep | null>(null);
  const [showRules, setShowRules] = useState(false);
  if (q.error) return <ErrorNote error={q.error} />;
  if (q.isPending || rules.isPending || !ws) return <Spinner />;
  const steps = q.data;
  const hasRules = !!rules.data?.text;
  const total = steps.length + (hasRules ? 1 : 0);
  const done = steps.filter((s) => s.doneAt).length + (rules.data?.agreedAt ? 1 : 0);

  return (
    <div className="page page-narrow">
      <PageHeader
        title="Getting started"
        text={
          total
            ? done === total
              ? "All done. You can come back and read these any time."
              : `${done} of ${total} done. Read each guide to the end, then agree to it.`
            : "The rules and first steps for new staff."
        }
      />
      {!total ? (
        <Empty
          icon={<ScrollText size={22} />}
          title="Nothing to do yet"
          text="When an admin adds rules or steps for new staff, they show up here."
          action={
            ws.my_perms.admin ? (
              <Link
                to="/w/$workspaceId/welcome"
                params={{ workspaceId }}
                className="btn btn-light btn-sm"
              >
                Set it up
              </Link>
            ) : undefined
          }
        />
      ) : (
        <ol className="card step-list">
          {hasRules && (
            <Step
              n={1}
              title="Workspace rules"
              hint={
                rules.data?.agreedAt
                  ? `Agreed ${day(rules.data.agreedAt)}`
                  : ws.my_role === "owner"
                    ? "You own this workspace, so you don't have to agree"
                    : "Read and agree"
              }
              done={!!rules.data?.agreedAt}
              action={
                <button className="btn btn-outline btn-sm" onClick={() => setShowRules(true)}>
                  {rules.data?.agreedAt ? "Read again" : "Read"}
                </button>
              }
            />
          )}
          {steps.map((s, i) => (
            <Step
              key={s.id}
              n={i + (hasRules ? 2 : 1)}
              title={s.title}
              done={!!s.doneAt}
              hint={
                s.doneAt
                  ? s.kind === "guide"
                    ? `Read and agreed ${day(s.doneAt)}`
                    : `Done ${day(s.doneAt)}`
                  : s.kind === "guide"
                    ? "Read and agree"
                    : s.kind === "training"
                      ? "Done once a host marks you as passed"
                      : "Done once a host marks you as here"
              }
              action={
                s.kind === "guide" ? (
                  <button className="btn btn-outline btn-sm" onClick={() => setReading(s)}>
                    {s.doneAt ? "Read again" : "Read"}
                  </button>
                ) : s.doneAt ? null : (
                  <Link
                    to={
                      s.kind === "training"
                        ? "/w/$workspaceId/trainings"
                        : "/w/$workspaceId/sessions"
                    }
                    params={{ workspaceId }}
                    className="btn btn-outline btn-sm"
                  >
                    {s.kind === "training" ? "My trainings" : "Find a session"}
                  </Link>
                )
              }
            />
          ))}
        </ol>
      )}
      {reading && (
        <AgreeSheet
          from={ws.name}
          icon={ws.icon_url ?? ws.roblox_group_icon}
          title={reading.title}
          text={reading.text || "This guide is empty."}
          agreedAt={reading.doneAt}
          onAgree={() => agree({ data: { id: workspaceId, stepId: reading.id } })}
          onDone={() => {
            setReading(null);
            void client.invalidateQueries({ queryKey: ["checklist", workspaceId] });
          }}
          onClose={() => setReading(null)}
        />
      )}
      {showRules && <RulesSheet ws={ws} onClose={() => setShowRules(false)} />}
    </div>
  );
}

function Step({
  n,
  title,
  hint,
  done,
  action,
}: {
  n: number;
  title: string;
  hint: string;
  done: boolean;
  action: React.ReactNode;
}) {
  return (
    <li className={done ? "is-done" : ""}>
      <span className="step-mark">{done ? <Check size={18} aria-label="Done" /> : n}</span>
      <span className="list-grow">
        <strong>{title}</strong>
        <small>{hint}</small>
      </span>
      {action}
    </li>
  );
}
