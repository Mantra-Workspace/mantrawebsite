import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "@/lib/toast";
import { useMantraAuth } from "@/components/mantra/auth-context";
import {
  deleteRecord,
  getWorkspace,
  listRecords,
  saveRecord,
  updateWorkspace,
} from "./api.functions";
import type { Workspace } from "./types";
import { getPlanLimits } from "./site.functions";

type Table =
  | "sessions"
  | "notices"
  | "staff_actions"
  | "wall_posts"
  | "documents"
  | "role_binds"
  | "bot_jobs"
  | "staff_members"
  | "mod_cases";

export function useWorkspace(id: string) {
  const { user } = useMantraAuth();
  const load = useServerFn(getWorkspace);
  return useQuery({
    queryKey: ["workspace", id],
    queryFn: () => load({ data: { id } }),
    enabled: !!user,
  });
}

export function useRecords<T>(
  table: Table,
  workspaceId: string,
  opts: { refetchInterval?: number } = {},
) {
  const { user } = useMantraAuth();
  const load = useServerFn(listRecords);
  return useQuery({
    queryKey: ["records", table, workspaceId],
    queryFn: async () => (await load({ data: { table, workspaceId } })) as T[],
    enabled: !!user,
    ...(opts.refetchInterval ? { refetchInterval: opts.refetchInterval } : {}),
  });
}

export function useSaveRecord(table: Table, workspaceId: string, success?: string) {
  const save = useServerFn(saveRecord);
  const client = useQueryClient();
  return useMutation({
    mutationFn: (args: { recordId?: string; values: Record<string, unknown> }) =>
      save({
        data: {
          table,
          workspaceId,
          values: args.values,
          ...(args.recordId ? { recordId: args.recordId } : {}),
        },
      }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["records", table, workspaceId] });
      if (success) toast.success(success);
    },
    onError: (e) => toast.error(e.message),
  });
}

export function useDeleteRecord(table: Table, workspaceId: string) {
  const remove = useServerFn(deleteRecord);
  const client = useQueryClient();
  return useMutation({
    mutationFn: (recordId: string) => remove({ data: { table, workspaceId, recordId } }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["records", table, workspaceId] }),
    onError: (e) => toast.error(e.message),
  });
}

export function useUpdateWorkspace(id: string) {
  const update = useServerFn(updateWorkspace);
  const client = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<Workspace>) => update({ data: { id, patch: patch as never } }),
    onSuccess: () => {
      client.invalidateQueries({ queryKey: ["workspace", id] });
      client.invalidateQueries({ queryKey: ["workspaces"] });
      toast.success("Saved.");
    },
    onError: (e) => toast.error(e.message),
  });
}

export const ROLE_RANK = { owner: 4, admin: 3, manager: 2, staff: 1 } as const;
export function can(role: keyof typeof ROLE_RANK | undefined, min: keyof typeof ROLE_RANK) {
  return !!role && ROLE_RANK[role] >= ROLE_RANK[min];
}

/** The workspace's plan row (limits and switches), from the shared plan list. */
export function usePlanFor(ws: { plan: string } | undefined) {
  const load = useServerFn(getPlanLimits);
  const q = useQuery({ queryKey: ["plan-limits"], queryFn: () => load(), staleTime: 30000 });
  return q.data?.find((p) => p.plan === (ws?.plan ?? "free")) ?? null;
}

/** Pro or better, counting custom plans by the tier they're based on. */
export function useIsPro(ws: { plan: string } | undefined) {
  const p = usePlanFor(ws);
  const tier = p?.base_tier ?? ws?.plan ?? "free";
  return tier === "pro" || tier === "ultra";
}
