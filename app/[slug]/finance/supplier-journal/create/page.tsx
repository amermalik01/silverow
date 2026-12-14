// app/[slug]/finance/supplier-journal/create/page.tsx

import PartyJournalForm from "@/app/components/finance/party-journal/PartyJournalForm";

export default async function SupplierJournalCreatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <PartyJournalForm slug={slug} partyType="supplier" />;
}
