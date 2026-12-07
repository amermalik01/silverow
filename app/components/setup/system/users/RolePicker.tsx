// app/components/setup/system/users/RolePicker.tsx
"use client";

import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";
import type { RbacRole } from "@/types/rbac";

type Props = {
  roles: RbacRole[];
  value: string[];
  onChange: (ids: string[]) => void;
};

export default function RolePicker({ roles, value, onChange }: Props) {
  if (!roles.length) {
    return (
      <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-slate-700">
        No roles yet. Create roles in the Roles tab first.
      </p>
    );
  }

  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <div className="grid max-h-56 gap-1.5 overflow-y-auto sm:grid-cols-2">
      {roles.map((role) => {
        const active = value.includes(role.id);

        return (
          <button
            key={role.id}
            type="button"
            onClick={() => toggle(role.id)}
            aria-pressed={active}
            className={cn(
              "flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition",
              active
                ? "border-emerald-500 bg-emerald-50 dark:border-emerald-700 dark:bg-emerald-950/30"
                : "border-slate-200 hover:border-emerald-300 dark:border-slate-700",
            )}
          >
            <span
              className={cn(
                "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border",
                active ? "border-emerald-600 bg-emerald-600 text-white" : "border-slate-300 bg-white dark:bg-slate-900",
              )}
            >
              {active && <Icon icon="solar:check-read-linear" width={14} />}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-200">
                {role.name}
              </span>
              <span className="text-[11px] text-slate-500">{role.permission_count} permissions</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
