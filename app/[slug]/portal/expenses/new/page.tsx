// app/[slug]/portal/expenses/new/page.tsx

import ClaimForm from "@/app/components/expenses/form/ClaimForm";

export default async function NewMyClaimPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ClaimForm apiBase="/api/me/expenses" backHref={`/${slug}/portal/expenses`} />;
}
