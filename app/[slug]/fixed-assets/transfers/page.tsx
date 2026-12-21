// app/[slug]/fixed-assets/transfers/page.tsx

import AssetTransferView from "@/app/components/fixed-assets/transfers/AssetTransferView";

export default async function AssetTransferPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <AssetTransferView slug={slug} />;
}
