// app/[slug]/finance/bank-feed/accounts/[id]/page.tsx

import AccountRecord from "@/app/components/finance/bank-feed/AccountRecord";

export default async function BankFeedAccountsRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <AccountRecord id={id} />;
}
