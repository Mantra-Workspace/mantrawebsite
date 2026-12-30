import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import type { OrderAction, Target } from "@/lib/mantra/freshway";
import { freshwayOrder } from "@/lib/mantra/freshway.functions";

type Order = {
  action: OrderAction;
  server?: string;
  /** For all servers of one game. */
  place?: number;
  target?: { kind: Target; id: string };
};

/** Sends an order to the game and refreshes the page. */
export function useOrder(done: string) {
  const send = useServerFn(freshwayOrder);
  const client = useQueryClient();
  return useMutation({
    mutationFn: (order: Order) => send({ data: order }),
    onSuccess: () => toast.success(done),
    onError: (e) => toast.error(e.message),
    onSettled: () => client.invalidateQueries({ queryKey: ["freshway"] }),
  });
}
