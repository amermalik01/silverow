// app/components/shared/QuickActionsCard.tsx
//
// "Quick Actions" widget used on module dashboards (parties, items, ...).
// Styled like the sidebar (deep emerald gradient) so it stands out from the
// white data cards: mint heading chip, glass action buttons, and the first
// action highlighted as the primary one.

"use client";

import Link from "next/link";
import { Icon } from "@iconify/react";

export type QuickAction = {
  label: string;
  icon: string;
  href: string;
  /** Optional one-line hint under the label. */
  description?: string;
};

type Props = {
  actions: QuickAction[];
  title?: string;
  subtitle?: string;
  className?: string;
};

export default function QuickActionsCard({
  actions,
  title = "Quick Actions",
  subtitle = "Shortcuts to common tasks",
  className = "",
}: Props) {
  return (
    <section
      className={`relative overflow-hidden rounded-2xl border border-emerald-950/40  text-white  shadow-md ${className}`}
    >
      {/* decorative glows */}
      {/* <span
        aria-hidden
        className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-emerald-400/20 blur-2xl"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-16 -left-10 h-40 w-40 rounded-full bg-emerald-300/10 blur-2xl"
      /> */}
      {/* bg-gradient-to-br from-[#0a3d22] via-[#0f5130] to-[#14663c]  */}

      <div className="relative mb-4 flex items-center gap-3 text-black border border-emerald-200/80 bg-gradient-to-br from-emerald-50 to-white p-5">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-300 text-emerald-950 shadow-[0_0_16px_rgba(110,231,183,0.45)]">
          <Icon icon="tabler:bolt" className="h-5.5 w-5.5" />
        </span>
        <div className="leading-tight">
          <h3 className="text-base font-bold tracking-tight text-emerald">{title}</h3>
          <p className="text-[11px] text-emerald">{subtitle}</p>
          {/* -100/70 */}
        </div>
      </div>

      <div className="relative space-y-2.5 p-5">
        {actions.map((action, index) => {
          const primary = index === 0;
          return (
            <Link
              key={action.label}
              href={action.href}
              className={`group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-all duration-150 hover:-translate-y-0.5 ${
                primary
                  ? "text-emerald-900 shadow-sm hover:shadow-md border border-emerald-950/40"
                  : "text-emerald-900 shadow-sm hover:shadow-md border border-emerald-950/40"
                  // : "bg-gradient-to-br from-[#0a3d22] via-[#0f5130] to-[#14663c] text-white border border-emerald-950/40"
              }`}
            >{/* 
            bg-white 
            bg-white/[0.07] border border-white/15 hover:border-white/30 hover:bg-white/[0.14] */}
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                  primary
                    ? "bg-emerald-600 text-white"
                    : "bg-emerald-600 text-white"
                    // : "bg-white/15 text-emerald-100 group-hover:bg-emerald-300 group-hover:text-emerald-950"
                }`}
              >
                <Icon icon={action.icon} className="h-4.5 w-4.5" />
              </span>

              <span className="min-w-0 flex-1">
                <span className="block truncate">{action.label}</span>
                {action.description && (
                  <span
                    className={`block truncate text-[11px] font-normal ${
                      primary 
                      ? "text-emerald-700/80"
                      : "text-emerald-700/80"
                      // : "text-emerald-100/60"
                    }`}
                  >
                    {action.description}
                  </span>
                )}
              </span>

              <Icon
                icon="tabler:arrow-right"
                className={`h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1 ${
                  primary ? "text-emerald-700" : "text-emerald-100/70"
                }`}
              />
            </Link>
          );
        })}
      </div>
    </section>
  );
}
