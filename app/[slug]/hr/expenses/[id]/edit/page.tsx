// app/[slug]/hr/expenses/[id]/edit/page.tsx

import ClaimForm from "@/app/components/expenses/form/ClaimForm";

export default async function EditClaimPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return <ClaimForm apiBase="/api/hr/expenses" backHref={`/${slug}/hr/expenses`} claimId={id} chooseEmployee />;
}
