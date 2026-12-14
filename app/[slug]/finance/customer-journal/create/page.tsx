// app/[slug]/finance/customer-journal/create/page.tsx

import PartyJournalForm from "@/app/components/finance/party-journal/PartyJournalForm";

export default async function CustomerJournalCreatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PartyJournalForm slug={slug} partyType="customer" />;
}
