// app/[slug]/finance/bank-feed/transactions/page.tsx

import { Suspense } from "react";

import { TransactionsPage } from "@/app/components/finance/bank-feed/BankFeedListPages";

export default function BankFeedTransactionsPage() {
  return <Suspense><TransactionsPage /></Suspense>;
}
