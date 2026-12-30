// app/components/setup/system/users/UserList.tsx
"use client";

import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";
import type { RbacUser } from "@/types/rbac";

import { formatLastSignIn, initials, smallButton } from "./loginUi";

type Props = {
  users: RbacUser[];
  meId: string;
  meIsAdmin: boolean;
  /** null = no right to change logins. */
  onEdit: ((user: RbacUser) => void) | null;
  onResetPassword: ((user: RbacUser) => void) | null;
  onToggleStatus: ((user: RbacUser) => void) | null;
  /** Turn off someone's two-factor authentication (lost phone). */
  onResetMfa?: ((user: RbacUser) => void) | null;
  /** Unlock a login locked by failed sign-ins. */
  onUnlock?: ((user: RbacUser) => void) | null;
  busyId?: string | null;
};

export function RoleChips({ user, compact = false }: { user: RbacUser; compact?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {user.is_admin && (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900">
          <Icon icon="tabler:crown" width={12} />
          {compact ? "Company admin" : "Company admin · full access"}
        </span>
      )}
      {user.roles.map((role) => (
        <span
          key={role.id}
          className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
        >
          {role.name}
        </span>
      ))}
      {!user.is_admin && user.roles.length === 0 && (
        <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-600 ring-1 ring-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:ring-rose-900">
          <Icon icon="tabler:alert-triangle" width={12} />
          No role – can&apos;t open anything
        </span>
      )}
    </div>
  );
}

export function LoginStatusBadge({
  user,
}: {
  user: Pick<RbacUser, "status" | "must_change_password"> & Partial<Pick<RbacUser, "mfa_enabled" | "is_locked">>;
}) {
  const active = user.status === "active";

  return (
    <div className="flex flex-col items-start gap-1">
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
          active
            ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900"
            : "bg-slate-100 text-slate-500 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700",
        )}
      >
        <span className={cn("size-1.5 rounded-full", active ? "bg-emerald-500" : "bg-slate-400")} />
        {active ? "Can sign in" : "Blocked"}
      </span>
      {active && user.is_locked && (
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-700 dark:text-rose-400">
          <Icon icon="tabler:lock-exclamation" width={11} />
          Locked: failed sign-ins
        </span>
      )}
      {user.mfa_enabled && (
        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
          <Icon icon="tabler:shield-check" width={11} />
          Two-factor on
        </span>
      )}
      {active && user.must_change_password && (
        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400">
          <Icon icon="tabler:key" width={11} />
          Temporary password
        </span>
      )}
    </div>
  );
}

export default function UserList({
  users,
  meId,
  meIsAdmin,
  onEdit,
  onResetPassword,
  onToggleStatus,
  onResetMfa,
  onUnlock,
  busyId,
}: Props) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead>
          <tr className="bg-emerald-800 text-left text-[11px] font-semibold tracking-wide text-white">
            <th className="px-4 py-2.5">Person</th>
            <th className="px-4 py-2.5">Employee</th>
            <th className="px-4 py-2.5">Roles</th>
            <th className="px-4 py-2.5">Status</th>
            <th className="px-4 py-2.5">Last sign-in</th>
            <th className="px-4 py-2.5 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {users.map((user) => {
            const active = user.status === "active";
            const label = user.name || user.email;
            const isMe = user.id === meId;
            const protectedAdmin = user.is_admin && !meIsAdmin;

            return (
              <tr key={user.id} className="align-middle transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/10">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold",
                        user.is_admin
                          ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                          : active
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                            : "bg-slate-100 text-slate-400 dark:bg-slate-800",
                      )}
                    >
                      {initials(label) || "U"}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900 dark:text-white">
                        {label}
                        {isMe && <span className="ml-1.5 text-[11px] font-medium text-slate-400">(you)</span>}
                      </p>
                      <p className="truncate text-xs text-slate-500">{user.email}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  {user.employee_name ? (
                    <div className="min-w-0">
                      <p className="truncate text-[13px] text-slate-700 dark:text-slate-200">{user.employee_name}</p>
                      {user.employee_code && <p className="text-[11px] text-slate-400">{user.employee_code}</p>}
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400">Not linked</span>
                  )}
                </td>
                <td className="max-w-[280px] px-4 py-3">
                  <RoleChips user={user} compact />
                </td>
                <td className="px-4 py-3">
                  <LoginStatusBadge user={user} />
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                  {formatLastSignIn(user.last_login_at)}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1.5">
                    {onEdit && (
                      <button
                        type="button"
                        onClick={() => onEdit(user)}
                        disabled={protectedAdmin}
                        title={protectedAdmin ? "Only a company admin can change a company admin" : "Edit login"}
                        className={smallButton}
                      >
                        <Icon icon="tabler:edit" width={14} />
                        Edit
                      </button>
                    )}
                    {onResetPassword && (
                      <button
                        type="button"
                        onClick={() => onResetPassword(user)}
                        disabled={protectedAdmin}
                        title="Reset password"
                        aria-label="Reset password"
                        className={smallButton}
                      >
                        <Icon icon="tabler:key" width={14} />
                      </button>
                    )}
                    {onUnlock && user.is_locked && (
                      <button
                        type="button"
                        onClick={() => onUnlock(user)}
                        disabled={protectedAdmin || busyId === user.id}
                        title="Unlock (locked by failed sign-ins)"
                        aria-label="Unlock"
                        className={cn(smallButton, "border-rose-200 text-rose-700 hover:border-rose-400")}
                      >
                        <Icon icon="tabler:lock-open-2" width={14} />
                      </button>
                    )}
                    {onResetMfa && user.mfa_enabled && (
                      <button
                        type="button"
                        onClick={() => onResetMfa(user)}
                        disabled={protectedAdmin || busyId === user.id}
                        title="Reset two-factor (lost phone)"
                        aria-label="Reset two-factor"
                        className={smallButton}
                      >
                        <Icon icon="tabler:shield-off" width={14} />
                      </button>
                    )}
                    {onToggleStatus && (
                      <button
                        type="button"
                        onClick={() => onToggleStatus(user)}
                        disabled={isMe || protectedAdmin || busyId === user.id}
                        title={isMe ? "You can't block yourself" : active ? "Block sign-in" : "Allow sign-in"}
                        aria-label={active ? "Block sign-in" : "Allow sign-in"}
                        className={cn(
                          smallButton,
                          active
                            ? "hover:border-rose-300 hover:text-rose-700"
                            : "border-emerald-200 text-emerald-800 hover:border-emerald-400",
                        )}
                      >
                        <Icon
                          icon={busyId === user.id ? "tabler:loader-2" : active ? "tabler:lock" : "tabler:lock-open"}
                          width={14}
                          className={busyId === user.id ? "animate-spin" : undefined}
                        />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
