// app/[slug]/finance/bank-feed/imports/[id]/page.tsx

import ImportRecord from "@/app/components/finance/bank-feed/ImportRecord";

export default async function BankFeedImportsRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ImportRecord id={id} />;
}
