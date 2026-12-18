// app/[slug]/support/tickets/page.tsx

import TicketDashboard from "@/app/components/support/tickets/TicketDashboard";

export default async function SupportTicketsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ created?: string | string[] }>;
}) {
  const { slug } = await params;
  const { created } = await searchParams;

  return <TicketDashboard slug={slug} createdNo={typeof created === "string" && created ? created : null} />;
}
