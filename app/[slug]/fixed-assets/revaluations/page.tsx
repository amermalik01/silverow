// app/[slug]/fixed-assets/revaluations/page.tsx

import AssetRevaluationView from "@/app/components/fixed-assets/revaluations/AssetRevaluationView";

export default async function AssetRevaluationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <AssetRevaluationView slug={slug} />;
}
