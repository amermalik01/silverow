// app/components/support/tickets/page/pageUi.tsx
// Pieces shared by the ticket page's tabs.

"use client";

import { useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { cardClass } from "../ticketUi";

export function Card({
  title,
  icon,
  action,
  children,
  className = "",
  bodyClassName = "p-5",
}: {
  title: string;
  icon: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`${cardClass} ${className}`}>
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
          <Icon icon={icon} className="text-xl text-slate-600 dark:text-slate-400" />
          {title}
        </h2>
        {action}
      </header>
      <div className={bodyClassName}>{children}</div>
    </section>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] items-center gap-3 py-1.5 text-sm">
      <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="min-w-0 font-medium text-slate-800 dark:text-slate-100">{children}</dd>
    </div>
  );
}

export const Empty = () => <span className="font-normal text-slate-400">—</span>;

/** 2026-12-16 → 16/12/2026 */
export const dateText = (iso: string | null | undefined) => (iso ? format(parseISO(iso), "dd/MM/yyyy") : null);

export const todayIso = () => format(new Date(), "yyyy-MM-dd");

const gbpFormat = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
export const money = (value: number) => gbpFormat.format(Number.isFinite(value) ? value : 0);

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

const AVATAR_COLORS = [
  "bg-emerald-100 text-emerald-800",
  "bg-sky-100 text-sky-800",
  "bg-rose-100 text-rose-800",
  "bg-amber-100 text-amber-800",
  "bg-violet-100 text-violet-800",
];

export function Avatar({ name, size = "h-9 w-9 text-xs" }: { name: string; size?: string }) {
  const color = AVATAR_COLORS[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full font-bold ${size} ${color}`}>
      {initials(name) || "?"}
    </span>
  );
}

/** The product's picture; a general product icon when there is none or it fails to load. Pass the display class (flex) in className. */
export function ProductImage({ src, alt, className, iconClass }: { src: string | null; alt: string; className: string; iconClass: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const showImage = !!src && failed !== src;

  return (
    <span className={`shrink-0 items-center justify-center overflow-hidden rounded-xl ${className}`}>
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element -- item pictures come from any host
        <img src={src} alt={alt} className="h-full w-full object-contain" onError={() => setFailed(src)} />
      ) : (
        <Icon icon="tabler:package" className={iconClass} aria-hidden />
      )}
    </span>
  );
}

const radioClass = "gap-2 py-2 pr-3 text-sm text-slate-700 focus:bg-emerald-50 focus:text-emerald-900 dark:text-slate-200";

/** A badge that opens a list to pick from, as the status button in the design. */
export function Picker<T extends string>({
  value,
  options,
  badge,
  dot,
  label,
  disabled,
  onPick,
}: {
  value: T;
  options: readonly T[];
  badge: string;
  dot: Record<T, string>;
  label: string;
  disabled: boolean;
  onPick: (value: T) => void;
}) {
  if (disabled) return <span className={`${badge} px-3 py-1.5 text-sm`}>{value}</span>;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={label} className={`${badge} gap-1.5 px-3 py-1.5 text-sm hover:opacity-90`}>
          {value}
          <Icon icon="tabler:chevron-down" className="text-base" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48 border border-slate-200 dark:border-slate-700">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onPick(v as T)}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o} value={o} className={radioClass}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${dot[o]}`} />
              {o}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Loading placeholder for a tab. */
export function TabSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
      <div className="h-72 animate-pulse rounded-xl bg-slate-100 xl:col-span-8 dark:bg-slate-800" />
      <div className="h-72 animate-pulse rounded-xl bg-slate-100 xl:col-span-4 dark:bg-slate-800" />
    </div>
  );
}

export function TabError({ message }: { message: string }) {
  return (
    <div className={`${cardClass} flex items-center gap-2 p-6 text-sm text-rose-700`}>
      <Icon icon="tabler:alert-circle" className="text-lg" />
      {message}
    </div>
  );
}
