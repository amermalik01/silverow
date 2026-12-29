// app/[slug]/finance/bank-feed/reconciliations/[id]/page.tsx

import ReconciliationRecord from "@/app/components/finance/bank-feed/ReconciliationRecord";

export default async function BankFeedReconciliationsRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReconciliationRecord id={id} />;
}
