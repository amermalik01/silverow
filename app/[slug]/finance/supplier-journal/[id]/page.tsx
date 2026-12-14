// app/[slug]/finance/supplier-journal/[id]/page.tsx

import PartyJournalForm from "@/app/components/finance/party-journal/PartyJournalForm";

export default async function SupplierJournalEditPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return <PartyJournalForm slug={slug} partyType="supplier" journalId={id} />;
}
