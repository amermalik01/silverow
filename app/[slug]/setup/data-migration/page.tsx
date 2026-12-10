// app/[slug]/setup/data-migration/page.tsx

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import DataMigrationBoard from "@/app/components/setup/data-migration/DataMigrationBoard";

export default function DataMigrationPage() {
  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Data Migration" }]} />

      <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="absolute inset-x-0 top-0 h-1 bg-[#103701] dark:bg-emerald-500" />

        <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3" />
              </svg>
            </div>

            <div>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">Data Migration</h1>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Bring your existing customers, suppliers, items and balances in from Excel.
              </p>
            </div>
          </div>

          <div className="hidden rounded-lg border border-emerald-100 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-400 sm:block">
            Import anything, in any order
          </div>
        </div>
      </div>

      <DataMigrationBoard />
    </div>
  );
}
