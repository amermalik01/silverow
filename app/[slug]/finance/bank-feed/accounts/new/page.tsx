// app/[slug]/finance/bank-feed/accounts/new/page.tsx

import { Suspense } from "react";

import AccountRecord from "@/app/components/finance/bank-feed/AccountRecord";

export default function BankFeedAccountsNewPage() {
  return (
    <Suspense>
      <AccountRecord />
    </Suspense>
  );
}
