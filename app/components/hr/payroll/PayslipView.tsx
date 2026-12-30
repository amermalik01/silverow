// app/components/hr/payroll/PayslipView.tsx
// A payslip PDF shown in the page, with download and back (Employee Portal › My Payslips).

"use client";

import Link from "next/link";
import { Icon } from "@iconify/react";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

export default function PayslipView({ url, backHref }: { url: string; backHref: string }) {
  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Employee Portal" }, { label: "My Payslips", href: backHref }, { label: "Payslip" }]} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
          <Icon icon="tabler:arrow-left" />
          My Payslips
        </Link>
        <a
          href={`${url}?download=1`}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900"
        >
          <Icon icon="tabler:download" />
          Download PDF
        </a>
      </div>
      <iframe
        title="Payslip"
        src={url}
        className="h-[80vh] w-full rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800"
      />
    </div>
  );
}
