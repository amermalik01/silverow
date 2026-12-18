// app/[slug]/support/tickets/new/page.tsx

import TicketForm from "@/app/components/support/tickets/TicketForm";

export default async function NewSupportTicketPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <TicketForm slug={slug} />;
}
