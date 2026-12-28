// app/[slug]/hr/expenses/new/page.tsx

import ClaimForm from "@/app/components/expenses/form/ClaimForm";

export default async function NewClaimPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ClaimForm apiBase="/api/hr/expenses" backHref={`/${slug}/hr/expenses`} chooseEmployee />;
}
