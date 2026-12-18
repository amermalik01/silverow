// app/components/support/tickets/TicketActionsMenu.tsx

"use client";

import Link from "next/link";
import { Icon } from "@iconify/react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type TicketPriority,
  type TicketStatus,
} from "@/lib/support/ticket-options";

import { PRIORITY_DOT, STATUS_DOT } from "./ticketUi";
import type { QuickChange, QuickChangeTarget } from "./useTicketQuickChange";

const itemClass = "gap-2 px-2.5 py-2 text-sm text-slate-700 focus:bg-emerald-50 focus:text-emerald-900 dark:text-slate-200";
const radioClass = "gap-2 py-2 pr-3 text-sm text-slate-700 focus:bg-emerald-50 focus:text-emerald-900 dark:text-slate-200";

/** The ⋮ quick actions on a ticket row: view; and for editors edit, change status, change priority. */
export default function TicketActionsMenu({
  ticket,
  slug,
  canEdit,
  onChange,
}: {
  ticket: QuickChangeTarget;
  slug: string;
  canEdit: boolean;
  onChange: (ticket: QuickChangeTarget, to: QuickChange) => void;
}) {
  const base = `/${slug}/support/tickets/${ticket.id}`;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${ticket.ticket_no}`}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 data-[state=open]:bg-slate-100 data-[state=open]:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-white dark:data-[state=open]:bg-slate-800"
        >
          <Icon icon="tabler:dots-vertical" className="text-lg" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-52 border border-slate-200 dark:border-slate-700">
        <DropdownMenuItem asChild className={itemClass}>
          <Link href={base}>
            <Icon icon="solar:eye-linear" className="text-base text-slate-500" />
            View
          </Link>
        </DropdownMenuItem>

        {canEdit && (
          <>
            <DropdownMenuItem asChild className={itemClass}>
              <Link href={`${base}/edit`}>
                <Icon icon="solar:pen-linear" className="text-base text-slate-500" />
                Edit
              </Link>
            </DropdownMenuItem>

            <DropdownMenuSeparator className="my-1 h-px bg-slate-100 dark:bg-slate-800" />

            <DropdownMenuSub>
              <DropdownMenuSubTrigger className={itemClass}>
                <Icon icon="solar:refresh-circle-linear" className="text-base text-slate-500" />
                Change Status
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-48 border border-slate-200 bg-white p-1 shadow-md dark:border-slate-700 dark:bg-slate-900">
                <DropdownMenuRadioGroup
                  value={ticket.status}
                  onValueChange={(value) => onChange(ticket, { status: value as TicketStatus })}
                >
                  {TICKET_STATUSES.map((s) => (
                    <DropdownMenuRadioItem key={s} value={s} className={radioClass}>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[s]}`} />
                      {s}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>

            <DropdownMenuSub>
              <DropdownMenuSubTrigger className={itemClass}>
                <Icon icon="solar:flag-linear" className="text-base text-slate-500" />
                Change Priority
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-40 border border-slate-200 bg-white p-1 shadow-md dark:border-slate-700 dark:bg-slate-900">
                <DropdownMenuRadioGroup
                  value={ticket.priority}
                  onValueChange={(value) => onChange(ticket, { priority: value as TicketPriority })}
                >
                  {TICKET_PRIORITIES.map((p) => (
                    <DropdownMenuRadioItem key={p} value={p} className={radioClass}>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${PRIORITY_DOT[p]}`} />
                      {p}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
