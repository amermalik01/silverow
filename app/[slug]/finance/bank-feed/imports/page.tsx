// app/[slug]/finance/bank-feed/imports/page.tsx

import { Suspense } from "react";

import { ImportsPage } from "@/app/components/finance/bank-feed/BankFeedListPages";

export default function BankFeedImportsPage() {
  return <Suspense><ImportsPage /></Suspense>;
}
