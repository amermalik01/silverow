// app/[slug]/reports/fa_revaluation/page.tsx

import FixedAssetReport from "@/app/components/reports/fixed-assets/FixedAssetReport";

export default async function FixedAssetRevaluationReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <FixedAssetReport slug={slug} initialType="revaluation" />;
}
