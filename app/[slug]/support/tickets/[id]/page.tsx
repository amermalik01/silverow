// app/[slug]/support/tickets/[id]/page.tsx

import { Suspense } from "react";

import TicketView from "@/app/components/support/tickets/TicketView";

export default async function SupportTicketPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  return (
    <Suspense>
      <TicketView slug={slug} id={id} />
    </Suspense>
  );
}
