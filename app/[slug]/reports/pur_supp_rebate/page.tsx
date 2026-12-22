// app/[slug]/reports/pur_supp_rebate/page.tsx

import RebateReport from "@/app/components/reports/rebates/RebateReport";

export default async function RebateReportPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <RebateReport slug={slug} side="PURCHASE" />;
}
