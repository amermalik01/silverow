// app/[slug]/hr/departments/page.tsx

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import HrLookupManager from "@/app/components/hr/shared/HrLookupManager";

export default async function DepartmentsPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          { label: "Employees", href: `/${slug}/hr/employees` },
          { label: "Departments" },
        ]}
      />
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
          Departments
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Organise employees into departments.</p>
      </div>
      <HrLookupManager endpoint="/api/hr/departments" label="Department" icon="tabler:building" />
    </div>
  );
}
