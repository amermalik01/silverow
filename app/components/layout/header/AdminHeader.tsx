// app/components/layout/header/AdminHeader.tsx
//
// Header for the super admin area — same look as the company header
// (white bar, profile on the right), with a "Super Admin" badge instead of
// the company search / brand.

"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { Icon } from "@iconify/react";

import Profile from "./Profile";
import FullLogo from "../shared/logo/FullLogo";
import CompanySidebar from "../sidebar/CompanySidebar";
import { adminSidebarItems } from "../sidebar/admin_sidebaritems";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { VisuallyHidden } from "@radix-ui/react-visually-hidden";

export default function AdminHeader() {
  const [isOpen, setIsOpen] = useState(false);
  const { data: session } = useSession();

  const user = session?.user as
    | { name?: string | null; email?: string | null }
    | undefined;
  const userName = user?.name || user?.email || "Administrator";

  const badge = (
    <span className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50 to-white px-3 py-1.5 dark:border-emerald-900 dark:from-emerald-950/50 dark:to-transparent">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm">
        <Icon icon="tabler:shield-lock" className="h-4 w-4" />
      </span>
      <span className="leading-tight">
        <span className="block text-xs font-bold text-emerald-900 dark:text-emerald-200">
          Super Admin
        </span>
        <span className="block text-[10px] text-emerald-700/80 dark:text-emerald-400/80">
          Platform administration
        </span>
      </span>
    </span>
  );

  return (
    <>
      <header className="h-16 shrink-0 border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-[#11161D]">
        <nav className="flex h-16 w-full items-center justify-between gap-3 px-4 xl:px-6">
          {/* Mobile: menu + logo */}
          <div className="flex items-center gap-2 xl:hidden">
            <button
              type="button"
              onClick={() => setIsOpen(true)}
              className="rounded-full p-2 transition hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open sidebar"
            >
              <Icon
                icon="tabler:menu-2"
                height={20}
                width={20}
                className="text-slate-700 dark:text-slate-200"
              />
            </button>
            <div className="max-w-[140px] overflow-hidden">
              <FullLogo />
            </div>
          </div>

          {/* Desktop: badge on the left */}
          <div className="hidden xl:block">{badge}</div>

          {/* Right side */}
          <div className="flex items-center gap-3">
            <div className="hidden sm:block xl:hidden">{badge}</div>

            <div className="hidden text-right leading-tight md:block">
              <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">
                {userName}
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                Platform administrator
              </span>
            </div>

            <div className="mx-1 hidden h-8 w-px bg-slate-200 md:block dark:bg-slate-700" />

            <Profile />
          </div>
        </nav>
      </header>

      {/* Mobile sidebar — same themed sidebar as desktop */}
      <Sheet open={isOpen} onOpenChange={setIsOpen}>
        <SheetContent side="left" className="w-[240px] border-r border-white/10 p-0">
          <VisuallyHidden>
            <SheetTitle>Sidebar</SheetTitle>
          </VisuallyHidden>
          <div className="h-full" onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) setIsOpen(false);
          }}>
            <CompanySidebar sections={adminSidebarItems} />
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
