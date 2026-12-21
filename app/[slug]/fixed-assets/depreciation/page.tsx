// app/[slug]/fixed-assets/depreciation/page.tsx

import DepreciationView from "@/app/components/fixed-assets/depreciation/DepreciationView";

export default async function DepreciationPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <DepreciationView slug={slug} />;
}
