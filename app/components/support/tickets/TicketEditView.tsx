// app/components/support/tickets/TicketEditView.tsx

"use client";

import Link from "next/link";
import { Icon } from "@iconify/react";
import useSWR from "swr";

import type { SupportTicketDetail } from "@/types/support/ticket";

import TicketForm from "./TicketForm";
import { cardClass, fetchData, secondaryButtonClass } from "./ticketUi";

/** Loads the ticket, then shows the ticket form filled in. */
export default function TicketEditView({ slug, id }: { slug: string; id: string }) {
  const { data, error } = useSWR<SupportTicketDetail, Error>(`/api/support/tickets/${id}`, fetchData<SupportTicketDetail>, {
    revalidateOnFocus: false,
  });

  if (error) {
    return (
      <div className={`${cardClass} p-10 text-center`}>
        <Icon icon="solar:ticket-linear" className="mx-auto text-4xl text-slate-300" />
        <p className="mt-2 text-sm font-semibold text-slate-700 dark:text-slate-200">{error.message}</p>
        <Link href={`/${slug}/support/tickets`} className={`${secondaryButtonClass} mt-4`}>
          <Icon icon="tabler:arrow-left" className="text-base" />
          Back to tickets
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="space-y-4">
        <div className="h-11 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        <div className="h-96 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
      </div>
    );
  }

  return <TicketForm key={data.id} slug={slug} ticket={data} />;
}
