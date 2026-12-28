// app/[slug]/portal/expenses/[id]/edit/page.tsx

import ClaimForm from "@/app/components/expenses/form/ClaimForm";

export default async function EditMyClaimPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return <ClaimForm apiBase="/api/me/expenses" backHref={`/${slug}/portal/expenses`} claimId={id} />;
}
