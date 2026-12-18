// app/[slug]/support/tickets/[id]/edit/page.tsx

import TicketEditView from "@/app/components/support/tickets/TicketEditView";

export default async function EditSupportTicketPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  return <TicketEditView slug={slug} id={id} />;
}
