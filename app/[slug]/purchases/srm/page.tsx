// app/[slug]/purchases/srm/page.tsx

import PartyList from "@/app/components/parties/PartyList";

export default async function SRMPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <PartyList
      slug={slug}
      title="SRM"
      moduleKey="srm_vendors"
      roleFlag="is_srm_vendor"
      basePath="purchases/srm"
    />
  );
}
