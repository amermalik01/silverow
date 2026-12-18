// app/components/support/tickets/useTicketQuickChange.ts

"use client";

import { useCallback } from "react";
import { useSWRConfig } from "swr";
import { toast } from "sonner";

import { useUndoRedo, type UndoRedo } from "@/lib/hooks/useUndoRedo";
import type { TicketPriority, TicketStatus } from "@/lib/support/ticket-options";
import type { SupportTicketQuickChangeResult } from "@/types/support/ticket";

import { sendJson } from "./ticketUi";

export type QuickChange = { status: TicketStatus } | { priority: TicketPriority };

export interface QuickChangeTarget {
  id: string;
  ticket_no: string;
  status: TicketStatus;
  priority: TicketPriority;
}

/**
 * Status / priority changes from the ⋮ menu and the ticket header.
 * Each change can be undone (Undo button, the toast, or Ctrl+Z) and redone.
 */
export function useTicketQuickChange(): { history: UndoRedo; change: (ticket: QuickChangeTarget, to: QuickChange) => Promise<void> } {
  const { mutate } = useSWRConfig();

  const history = useUndoRedo({
    onError: (err) => toast.error(err.message),
    onDone: (action, direction) => toast.success(`${direction === "undo" ? "Undone" : "Redone"}: ${action.label}`),
  });

  const refresh = useCallback(
    () => mutate((key) => typeof key === "string" && key.startsWith("/api/support/tickets")),
    [mutate],
  );

  const apply = useCallback(
    async (id: string, to: QuickChange) => {
      const result = await sendJson<SupportTicketQuickChangeResult>(`/api/support/tickets/${id}`, "PATCH", to);
      await refresh();
      return result;
    },
    [refresh],
  );

  const change = useCallback(
    async (ticket: QuickChangeTarget, to: QuickChange) => {
      if ("status" in to ? to.status === ticket.status : to.priority === ticket.priority) return;

      try {
        const result = await apply(ticket.id, to);
        const back: QuickChange =
          "status" in to ? { status: result.previous.status } : { priority: result.previous.priority };
        const label =
          "status" in to
            ? `${result.ticket_no} status set to ${to.status}`
            : `${result.ticket_no} priority set to ${to.priority}`;

        history.push({
          label,
          undo: async () => {
            await apply(ticket.id, back);
          },
          redo: async () => {
            await apply(ticket.id, to);
          },
        });

        toast.success(label, { action: { label: "Undo", onClick: () => void history.undo() } });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Could not change the ticket");
      }
    },
    [apply, history],
  );

  return { history, change };
}
