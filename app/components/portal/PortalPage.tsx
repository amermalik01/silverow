// app/components/portal/PortalPage.tsx
// Shared layout of the Employee Portal pages: breadcrumb, title and buttons, then the page itself
// once we know the login belongs to an employee.

"use client";

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";

import { cardClass } from "@/app/components/hr/leaves/leaveUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";

import { useMyEmployee } from "./useMyEmployee";

type Props = {
  title: string;
  description: string;
  icon: string;
  /** Buttons on the right of the title. Hidden when the login has no employee record. */
  actions?: ReactNode;
  children: ReactNode;
};

export default function PortalPage({ title, description, icon, actions, children }: Props) {
  const { profile, error, linked } = useMyEmployee();

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Employee Portal" }, { label: title }]} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon={icon} className="text-[26px]" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{title}</h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{description}</p>
          </div>
        </div>
        {linked && actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>

      {error ? (
        <div className={`${cardClass} p-6 text-center text-sm text-rose-600`}>{error.message}</div>
      ) : !profile ? (
        <div className="space-y-4">
          <div className={`${cardClass} h-28 animate-pulse`} />
          <div className={`${cardClass} h-64 animate-pulse`} />
        </div>
      ) : linked ? (
        children
      ) : (
        <section className={`${cardClass} flex items-start gap-3 p-5`}>
          <Icon icon="tabler:link-off" className="mt-0.5 shrink-0 text-2xl text-slate-400" />
          <div>
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Your login isn&apos;t linked to an employee record
            </div>
            <p className="mt-0.5 text-sm text-slate-500">
              This page shows your own HR records. Ask HR to link your login ({profile.user.email}) to your employee
              record.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
