// app/[slug]/finance/bank-feed/transactions/[id]/page.tsx

import LineWorkspace from "@/app/components/finance/bank-feed/LineWorkspace";

export default async function BankFeedTransactionsRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LineWorkspace id={id} />;
}
