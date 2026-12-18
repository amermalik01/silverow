// app/components/support/tickets/page/TicketAttachmentsTab.tsx

"use client";

import { useSWRConfig } from "swr";

import AttachmentsTab from "@/app/components/shared/AttachmentsTab";
import type { SupportTicketDetail } from "@/types/support/ticket";

import { cardClass } from "../ticketUi";

/** Photos, invoices and documents on a ticket (the shared attachments, module "support_ticket"). */
export default function TicketAttachmentsTab({ ticket, canEdit }: { ticket: SupportTicketDetail; canEdit: boolean }) {
  const { mutate } = useSWRConfig();

  return (
    <section className={`${cardClass} p-5`}>
      <AttachmentsTab
        module="support_ticket"
        recordId={ticket.id}
        readonly={!canEdit}
        showFolders={false}
        title="Attachments"
        emptyText="No files yet. Add photos of the fault, proof of purchase or invoices."
        uploadHint="Images, PDF, Word, Excel or text files"
        onChanged={() => void mutate((k) => typeof k === "string" && k.startsWith(`/api/support/tickets/${ticket.id}`))}
      />
    </section>
  );
}
