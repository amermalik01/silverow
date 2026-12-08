// app/[slug]/setup/inventory/warehouses/[id]/edit/page.tsx

import WarehouseRecord from "@/app/components/setup/inventory/warehouses/WarehouseRecord";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

export default async function EditWarehousePage({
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
          { label: "Edit" },
        ]}
      />
      <WarehouseRecord id={id} isReadOnly={false} />
    </div>
  );
}
