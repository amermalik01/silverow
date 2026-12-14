// app/[slug]/finance/customer-journal/[id]/page.tsx

import PartyJournalForm from "@/app/components/finance/party-journal/PartyJournalForm";

export default async function CustomerJournalEditPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return <PartyJournalForm slug={slug} partyType="customer" journalId={id} />;
}
