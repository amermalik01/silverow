// app/[slug]/setup/inventory/warehouses/[id]/page.tsx

import WarehouseRecord from "@/app/components/setup/inventory/warehouses/WarehouseRecord";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

export default async function ViewWarehousePage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          { label: "Warehouses", href: `/${slug}/setup/inventory/warehouses` },
          { label: "View" },
        ]}
      />
      <WarehouseRecord id={id} isReadOnly={true} />
    </div>
  );
}
