import { createContext, useContext, useState, type ReactNode } from "react";
import { useBlocker } from "@tanstack/react-router";
import { toast } from "@/lib/toast";
import { SaveBar } from "./blocks";
import { useSaveRecord, useUpdateWorkspace } from "@/lib/mantra/hooks";
import type { WorkspaceSummary } from "@/lib/mantra/types";

// Workspace settings are edited as a draft, like Discord's server settings: nothing is saved
// until you press Save changes. Leaving the page with unsaved changes is stopped and the
// save bar shakes, so nothing gets lost by accident.

type Patch = Partial<WorkspaceSummary>;
const DraftContext = createContext<(patch: Patch) => void>(() => {});

/** Change a setting in the draft (it isn't saved until Save changes). */
export function useDraftSet() {
  return useContext(DraftContext);
}

export function WorkspaceDraft({
  ws,
  children,
}: {
  ws: WorkspaceSummary;
  children: (draft: WorkspaceSummary) => ReactNode;
}) {
  const [patch, setPatch] = useState<Patch>({});
  const [shake, setShake] = useState(0);
  const update = useUpdateWorkspace(ws.id);
  const queue = useSaveRecord("bot_jobs", ws.id);
  const draft = { ...ws, ...patch } as WorkspaceSummary;
  const changed = Object.fromEntries(
    Object.entries(patch).filter(([k, v]) => v !== (ws as unknown as Record<string, unknown>)[k]),
  ) as Patch;
  const dirty = Object.keys(changed).length > 0;

  useBlocker({
    // Switching tabs on the same page keeps the draft, so only leaving the page is blocked.
    shouldBlockFn: ({ current, next }) => {
      if (!dirty || current.pathname === next.pathname) return false;
      setShake((n) => n + 1);
      return true;
    },
    enableBeforeUnload: dirty,
  });

  const save = () =>
    update.mutate(changed, {
      onSuccess: () => {
        if (ws.bot_connected_at && "nickname_template" in changed) {
          // Re-apply the new nickname template to everyone in the server.
          queue.mutate({ values: { kind: "sync_all", payload: {} } });
        }
        if (ws.bot_connected_at && "moderation_commands_enabled" in changed) {
          queue.mutate({ values: { kind: "refresh_guild", payload: {} } });
        }
        setPatch({});
        toast.success("Changes saved.");
      },
    });

  return (
    <DraftContext.Provider value={(p) => setPatch((cur) => ({ ...cur, ...p }))}>
      {children(draft)}
      <SaveBar
        dirty={dirty}
        saving={update.isPending}
        shake={shake}
        onSave={save}
        onDiscard={() => setPatch({})}
      />
    </DraftContext.Provider>
  );
}
