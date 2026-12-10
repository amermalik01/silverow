// app/components/layout/RouteGuard.tsx
"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { Icon } from "@iconify/react";

import { usePermissions } from "@/lib/hooks/usePermissions";

export default function RouteGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const params = useParams<{ slug: string }>();
  const { ready, canOpen } = usePermissions();

  const slug = params?.slug ?? "";

  if (!ready) {
    return (
      <div className="mt-4 h-[320px] animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/50" />
    );
  }

  if (canOpen(pathname, slug)) return <>{children}</>;

  return (
    <div className="mx-auto mt-16 flex max-w-md flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-white px-8 py-12 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600">
        <Icon icon="solar:lock-keyhole-linear" width={28} />
      </span>
      <h1 className="text-lg font-semibold text-slate-900 dark:text-white">
        You don&apos;t have access
      </h1>
      <p className="text-sm text-slate-500">
        Your role does not allow you to open this page. Ask your administrator
        to give your role access if you need it.
      </p>
      <Link
        href={`/${slug}/dashboard`}
        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700"
      >
        <Icon icon="solar:home-2-linear" width={16} />
        Go to dashboard
      </Link>
    </div>
  );
}
