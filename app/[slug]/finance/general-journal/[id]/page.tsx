// app/[slug]/finance/general-journal/[id]/page.tsx

import GeneralJournalForm from "@/app/components/finance/general-journal/GeneralJournalForm";

export default async function GeneralJournalEditPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return <GeneralJournalForm slug={slug} journalId={id} />;
}
