// app/[slug]/reports/fa_summary/page.tsx

import FixedAssetReport from "@/app/components/reports/fixed-assets/FixedAssetReport";

export default async function FixedAssetReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <FixedAssetReport slug={slug} initialType="summary" />;
}
