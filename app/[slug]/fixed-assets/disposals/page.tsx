// app/[slug]/fixed-assets/disposals/page.tsx

import AssetDisposalView from "@/app/components/fixed-assets/disposals/AssetDisposalView";

export default async function AssetDisposalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <AssetDisposalView slug={slug} />;
}
