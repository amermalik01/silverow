// app/[slug]/fixed-assets/page.tsx

import FixedAssetDashboard from "@/app/components/fixed-assets/dashboard/FixedAssetDashboard";

export default async function FixedAssetsDashboardPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <FixedAssetDashboard slug={slug} />;
}
