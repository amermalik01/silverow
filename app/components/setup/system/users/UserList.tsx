// app/components/setup/system/users/UserList.tsx
"use client";

import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";
import type { RbacUser } from "@/types/rbac";

type Props = {
  users: RbacUser[];
  onEdit: ((user: RbacUser) => void) | null;
};

function initials(text: string): string {
  return text
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

export default function UserList({ users, onEdit }: Props) {
  return (
    <div className="divide-y divide-slate-100 dark:divide-slate-800">
      {users.map((user) => {
        const active = user.status === "active";
        const label = user.name || user.email;

        return (
          <div
            key={user.id}
            className="flex flex-wrap items-center gap-4 px-5 py-3.5"
          >
            <span
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xs font-bold",
                active
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                  : "bg-slate-100 text-slate-400 dark:bg-slate-800",
              )}
            >
              {initials(label) || "U"}
            </span>

            <div className="min-w-[180px] flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                  {label}
                </span>
                {!active && (
                  <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-600 dark:bg-red-950/40">
                    Blocked
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-slate-500">
                {user.email}
                {user.employee_name ? ` · Employee: ${user.employee_name}` : ""}
              </p>
            </div>

            <div className="flex min-w-[200px] flex-[1.2] flex-wrap gap-1.5">
              {user.is_admin && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900">
                  <Icon icon="solar:crown-linear" width={12} />
                  Company admin (full access)
                </span>
              )}
              {user.roles.map((role) => (
                <span
                  key={role.id}
                  className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
                >
                  {role.name}
                </span>
              ))}
              {!user.is_admin && user.roles.length === 0 && (
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-500 dark:bg-slate-800">
                  No role yet – can&apos;t do anything
                </span>
              )}
            </div>

            {onEdit && (
              <button
                type="button"
                onClick={() => onEdit(user)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-700 dark:text-slate-300"
              >
                <Icon icon="solar:pen-2-linear" width={14} />
                Edit
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
