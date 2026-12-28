// app/components/portal/profile/AccountCard.tsx
// The login behind the profile: sign-in email, roles, and shortcuts to the HR screens for company admins.
// Shown to everyone, also when the login isn't linked to an employee.

"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";

import type { MyProfile } from "@/types/profile";

import { PortalCard } from "../PortalCard";

const ADMIN_LINKS = [
  { href: "hr/employees", label: "Employees", icon: "tabler:users" },
  { href: "hr/attendance", label: "Attendance", icon: "tabler:fingerprint" },
  { href: "hr/leaves", label: "Leaves", icon: "tabler:calendar-plus" },
  { href: "setup/system/roles", label: "Roles & access", icon: "tabler:shield-lock" },
];

export default function AccountCard({ profile }: { profile: MyProfile }) {
  const { slug } = useParams<{ slug: string }>();

  return (
    <PortalCard icon="tabler:shield-lock" title="Login & Access">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="mr-2 break-all text-slate-700 dark:text-slate-300">Signed in as {profile.user.email}</span>
        {profile.is_company_admin && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
            <Icon icon="tabler:crown" />
            Company admin
          </span>
        )}
        {profile.roles.map((role) => (
          <span key={role} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            {role}
          </span>
        ))}
      </div>

      {profile.is_company_admin && (
        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
          {ADMIN_LINKS.map((l) => (
            <Link
              key={l.href}
              href={`/${slug}/${l.href}`}
              className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-emerald-500 hover:bg-emerald-50/60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-emerald-950/30"
            >
              <Icon icon={l.icon} className="text-lg text-emerald-700" />
              {l.label}
            </Link>
          ))}
        </div>
      )}
    </PortalCard>
  );
}
