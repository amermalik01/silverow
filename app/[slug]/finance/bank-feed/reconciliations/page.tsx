// app/[slug]/finance/bank-feed/reconciliations/page.tsx

import { Suspense } from "react";

import { ReconciliationsPage } from "@/app/components/finance/bank-feed/BankFeedListPages";

export default function BankFeedReconciliationsPage() {
  return <Suspense><ReconciliationsPage /></Suspense>;
}
