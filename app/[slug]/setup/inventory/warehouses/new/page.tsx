// app/[slug]/setup/inventory/warehouses/new/page.tsx

import WarehouseRecord from "@/app/components/setup/inventory/warehouses/WarehouseRecord";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

export default async function NewWarehousePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          { label: "Warehouses", href: `/${slug}/setup/inventory/warehouses` },
          { label: "New Warehouse" },
        ]}
      />
      <WarehouseRecord isReadOnly={false} />
    </div>
  );
}
