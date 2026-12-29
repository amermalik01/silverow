// app/[slug]/finance/bank-feed/accounts/page.tsx

import { Suspense } from "react";

import { AccountsPage } from "@/app/components/finance/bank-feed/BankFeedListPages";

export default function BankFeedAccountsPage() {
  return <Suspense><AccountsPage /></Suspense>;
}
