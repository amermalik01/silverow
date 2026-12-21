// app/[slug]/fixed-assets/assets/[id]/page.tsx

import AssetFormView from "@/app/components/fixed-assets/assets/AssetFormView";

export default async function ViewAssetPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  return <AssetFormView key={id} slug={slug} assetId={id} initialMode="view" />;
}
