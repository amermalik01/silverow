// app/[slug]/finance/general-journal/create/page.tsx

import GeneralJournalForm from "@/app/components/finance/general-journal/GeneralJournalForm";

export default async function GeneralJournalCreatePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <GeneralJournalForm slug={slug} />;
}
