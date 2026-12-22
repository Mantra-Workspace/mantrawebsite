import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { useMantraAuth } from "@/components/mantra/auth-context";
import {
  autoSyncWorkspace,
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

/**
 * Keeps ranks, roles and the team in step with Roblox while a workspace is open. The server
 * decides whether a sync is due, so this is cheap to call and quiet when it fails.
 */
export function useAutoSync(ws: Workspace | undefined) {
  const sync = useServerFn(autoSyncWorkspace);
  const client = useQueryClient();
  const id = ws?.id ?? "";
  useQuery({
    queryKey: ["auto-sync", id, ws?.roblox_group_id, ws?.min_staff_rank, ws?.staff_source],
    queryFn: async () => {
      const r = await sync({ data: { id } });
      if (r.ran) {
        void client.invalidateQueries({ queryKey: ["records", "staff_members", id] });
        void client.invalidateQueries({ queryKey: ["members", id] });
        void client.invalidateQueries({ queryKey: ["workspace", id] });
      }
      return r;
    },
    enabled: !!id,
    retry: false,
    staleTime: 5 * 60000,
    refetchInterval: 5 * 60000,
  });
}
