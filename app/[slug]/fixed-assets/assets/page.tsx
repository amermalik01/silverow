// app/[slug]/fixed-assets/assets/page.tsx

import AssetRegisterList from "@/app/components/fixed-assets/assets/AssetRegisterList";

export default async function AssetRegisterPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <AssetRegisterList slug={slug} />;
}
