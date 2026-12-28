// app/components/hr/employees/employeeLook.ts
//
// The Prospects look (CRM › Prospects form and listing), shared by the Employees list and the
// employee record: fonts, sizes, field and card styles, and the icons of each section.

/** Card: white, rounded, light border. The title sits in its own bar (see cardHeaderClass). */
export const lookCardClass =
  "rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#11161D]";

export const lookCardHeaderClass =
  "flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800";

export const lookCardTitleClass = "flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100";

export const lookCardIconClass = "shrink-0 text-2xl text-emerald-600 dark:text-emerald-400";

export const lookCardDescriptionClass = "text-xs font-normal text-slate-500 dark:text-slate-400";

/** Text input (h-8, rounded-md, emerald focus ring). */
export const lookInputClass =
  "h-8 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:cursor-default disabled:border-slate-200 disabled:bg-slate-50 disabled:text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-emerald-500 dark:focus:ring-emerald-900/40 dark:disabled:border-slate-800 dark:disabled:bg-slate-900/70 dark:disabled:text-slate-300";

export const lookSelectClass = `${lookInputClass} cursor-pointer pr-8 disabled:cursor-default`;

/** Same input with room for an icon on the left (see lookFieldIconClass). */
export const lookIconInputClass = `${lookInputClass} pl-9`;

export const lookFieldIconClass =
  "pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-base text-emerald-600 dark:text-emerald-400";

/** Label beside a field (normal weight, like Prospects). */
export const lookLabelClass = "text-sm text-slate-800 dark:text-slate-300";

/** Label above a field. */
export const lookLabelAboveClass = "mb-1 block text-sm text-slate-800 dark:text-slate-300";

export const lookPrimaryButtonClass =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500";

export const lookSecondaryButtonClass =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

/** The page's big action button (list header), like "Add Prospect". */
export const lookPageButtonClass =
  "flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900";

/* The icon set of the Prospects form (lucide), for the tabler names used by the employee screens. */
const LUCIDE: Record<string, string> = {
  "tabler:user": "iconamoon:profile-light",
  "tabler:briefcase": "lucide:briefcase",
  "tabler:sitemap": "lucide:network",
  "tabler:coins": "lucide:coins",
  "tabler:cash": "lucide:banknote",
  "tabler:paperclip": "lucide:paperclip",
  "tabler:settings": "lucide:settings",
  "tabler:gift": "lucide:gift",
  "tabler:map-pin": "lucide:map-pin",
  "tabler:phone": "lucide:phone",
  "tabler:messages": "lucide:messages-square",
  "tabler:building-bank": "lucide:landmark",
  "tabler:building-community": "lucide:building-2",
  "tabler:id": "lucide:id-card",
  "tabler:id-badge-2": "lucide:badge-check",
  "tabler:heart-handshake": "lucide:heart-handshake",
  "tabler:car": "lucide:car",
  "tabler:gas-station": "lucide:fuel",
  "tabler:device-laptop": "lucide:laptop",
  "tabler:device-tablet": "lucide:tablet",
  "tabler:device-mobile": "lucide:smartphone",
  "tabler:lock-access": "lucide:lock-keyhole",
  "tabler:address-book": "lucide:contact",
  "tabler:forms": "lucide:file-text",
};

/** The Prospects (lucide) icon for an employee-screen icon; other icons are kept. */
export const lookIcon = (icon: string): string => LUCIDE[icon] ?? icon;
