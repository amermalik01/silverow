// app/components/parties/tabs/OverviewTile.tsx
//
// KPI tile used by the General ("Account Overview") and Finance
// ("Finance Overview") strips. With onClick it becomes a button that opens the
// Activity view; without it, it renders exactly like the old static tile.

"use client";

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";

type Props = {
  className: string;
  children: ReactNode;
  onClick?: () => void;
  /** Tooltip / accessible hint, e.g. "View open entries in Activity". */
  hint?: string;
};

export default function OverviewTile({
  className,
  children,
  onClick,
  hint,
}: Props) {
  if (!onClick) {
    return <div className={className}>{children}</div>;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      title={hint}
      aria-label={hint}
      className={`${className} group/tile relative w-full cursor-pointer text-left transition-all duration-150 hover:-translate-y-px hover:border-emerald-400 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 dark:hover:border-emerald-600`}
    >
      {children}
      <Icon
        icon="tabler:arrow-up-right"
        className="absolute right-2 top-2 h-3.5 w-3.5 text-emerald-700 opacity-0 transition-opacity group-hover/tile:opacity-100 dark:text-emerald-400"
      />
    </button>
  );
}
