// app/[slug]/purchases/purchase-orders/[id]/page.tsx

import { PurchaseOrderForm } from "@/app/components/purchases/purchase-orders/PurchaseOrderForm";

export default async function ViewPurchaseOrderPage({
  params,
}: {
  params: Promise<{
    slug: string;
    id: string;
  }>;
}) {
  const { slug, id } = await params;

  return <PurchaseOrderForm slug={slug} id={id} isReadOnly />;
}
