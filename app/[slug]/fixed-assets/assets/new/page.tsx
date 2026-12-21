// app/[slug]/fixed-assets/assets/new/page.tsx

import AssetFormView from "@/app/components/fixed-assets/assets/AssetFormView";

export default async function NewAssetPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <AssetFormView slug={slug} />;
}
