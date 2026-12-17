import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { useMantraAuth } from "@/components/mantra/auth-context";
import {
  deleteRecord,
  getWorkspace,
  listRecords,
  saveRecord,
  updateWorkspace,
} from "./api.functions";
import type { Workspace } from "./types";

type Table =
  | "sessions"
  | "notices"
  | "staff_actions"
  | "wall_posts"
  | "documents"
  | "role_binds"
  | "bot_jobs"
  | "staff_members"
  | "mod_cases"
  | "tickets"
  | "ticket_messages";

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
