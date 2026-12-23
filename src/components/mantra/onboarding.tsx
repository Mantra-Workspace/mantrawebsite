import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight } from "lucide-react";
import { AgreeSheet } from "./agree-sheet";
import { agreeToRules, myChecklist, workspaceRules } from "@/lib/mantra/onboarding.functions";
import type { WorkspaceSummary } from "@/lib/mantra/types";

export function useRules(id: string, enabled = true) {
  const load = useServerFn(workspaceRules);
  return useQuery({
    queryKey: ["ws-rules", id],
    queryFn: () => load({ data: { id } }),
    enabled,
    staleTime: 60000,
  });
}
export function useChecklist(id: string) {
  const load = useServerFn(myChecklist);
  return useQuery({
    queryKey: ["checklist", id],
    queryFn: () => load({ data: { id } }),
    retry: false,
  });
}

/** The workspace's own rules, to read and agree to. Not Mantra's terms. */
export function RulesSheet({
  ws,
  onClose,
  onDone,
  first = false,
}: {
  ws: WorkspaceSummary;
  onClose: () => void;
  onDone?: () => void;
  first?: boolean;
}) {
  const rules = useRules(ws.id);
  const agree = useServerFn(agreeToRules);
  const client = useQueryClient();
  const r = rules.data;
  if (!r?.text) return null;
  return (
    <AgreeSheet
      key={r.version}
      from={ws.name}
      icon={ws.icon_url ?? ws.roblox_group_icon}
      title={first ? `Welcome to ${ws.name}` : "Workspace rules"}
      intro={
        first
          ? "Read the rules before you start. The people who run this workspace wrote them."
          : ""
      }
      text={r.text}
      agreedAt={r.agreedAt}
      onAgree={() =>
        agree({ data: { id: ws.id, version: r.version } }).catch((e: unknown) => {
          void client.invalidateQueries({ queryKey: ["ws-rules", ws.id] });
          throw e;
        })
      }
      onDone={() => {
        void client.invalidateQueries({ queryKey: ["ws-rules", ws.id] });
        (onDone ?? onClose)();
      }}
      onClose={onClose}
    />
  );
}

/** Shown on opening a workspace until its rules are agreed to. "Not now" goes back to your list. */
export function RulesGate({ ws }: { ws: WorkspaceSummary }) {
  const navigate = useNavigate();
  const rules = useRules(ws.id);
  const [done, setDone] = useState(false);
  if (done || !rules.data?.mustAgree) return null;
  return (
    <RulesSheet
      ws={ws}
      first
      onDone={() => setDone(true)}
      onClose={() => void navigate({ to: "/dashboard" })}
    />
  );
}

/** A line on the overview for as long as there are steps left. */
export function GettingStartedCard({ workspaceId }: { workspaceId: string }) {
  const steps = useChecklist(workspaceId).data ?? [];
  const done = steps.filter((s) => s.doneAt).length;
  if (!steps.length || done === steps.length) return null;
  return (
    <Link to="/w/$workspaceId/getting-started" params={{ workspaceId }} className="card start-card">
      <span className="list-grow">
        <strong>Getting started</strong>
        <small>
          {done} of {steps.length} done. Next: {steps.find((s) => !s.doneAt)?.title}
        </small>
      </span>
      <ChevronRight size={18} />
    </Link>
  );
}
