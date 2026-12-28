// app/components/portal/PortalCard.tsx
// Building blocks for the Employee Portal pages: a titled card and a policy list.

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";

import { cardClass } from "@/app/components/hr/leaves/leaveUi";

export function PortalCard({
  icon,
  title,
  actions,
  className = "",
  children,
}: {
  icon: string;
  title: string;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`${cardClass} min-w-0 p-4 ${className}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Icon icon={icon} className="text-xl text-emerald-700 dark:text-emerald-400" />
        <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">{title}</h2>
        {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function PolicyList({ rules }: { rules: string[] }) {
  return (
    <ul className="space-y-2.5">
      {rules.map((rule) => (
        <li key={rule} className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
          <Icon icon="tabler:check" className="mt-0.5 shrink-0 text-base text-emerald-600" />
          {rule}
        </li>
      ))}
    </ul>
  );
}
