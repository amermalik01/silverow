// app/[slug]/finance/bank-feed/imports/new/page.tsx

import { Suspense } from "react";

import ImportWizard from "@/app/components/finance/bank-feed/ImportWizard";

export default function BankFeedImportsNewPage() {
  return <Suspense><ImportWizard /></Suspense>;
}
