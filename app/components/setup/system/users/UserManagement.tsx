// app/components/setup/system/users/UserManagement.tsx
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import { Button } from "@/components/ui/button";
import type { EmployeeOption, RbacRole, RbacUser } from "@/types/rbac";

import Can from "@/app/components/shared/Can";
import { usePermissions } from "@/lib/hooks/usePermissions";

import UserFormDialog from "./UserFormDialog";
import UserList from "./UserList";

type UsersResponse = { data: RbacUser[]; employees: EmployeeOption[]; error?: string };
type RolesResponse = { data: RbacRole[]; error?: string };

async function fetchAll() {
  const [usersRes, rolesRes] = await Promise.all([
    fetch("/api/setup/users"),
    fetch("/api/setup/roles"),
  ]);
  const usersJson: UsersResponse = await usersRes.json();
  const rolesJson: RolesResponse = await rolesRes.json();

  if (!usersRes.ok) throw new Error(usersJson.error ?? "Could not load users");
  if (!rolesRes.ok) throw new Error(rolesJson.error ?? "Could not load roles");

  return { users: usersJson.data, employees: usersJson.employees, roles: rolesJson.data };
}

export default function UserManagement() {
  const [users, setUsers] = useState<RbacUser[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [roles, setRoles] = useState<RbacRole[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const { can } = usePermissions();
  const [dialog, setDialog] = useState<{ open: boolean; user: RbacUser | null }>({
    open: false,
    user: null,
  });

  const load = useCallback(() => {
    fetchAll()
      .then((result) => {
        setUsers(result.users);
        setEmployees(result.employees);
        setRoles(result.roles);
        setError(null);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : "Could not load users"),
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) =>
      [u.name, u.email, u.employee_name, ...u.roles.map((r) => r.name)]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [users, search]);

  if (loading) {
    return <div className="h-[320px] animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/50" />;
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-red-100 bg-red-50/50 px-6 py-12 text-center dark:border-red-900/40 dark:bg-red-950/20">
        <Icon icon="solar:shield-warning-linear" width={32} className="text-red-500" />
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{error}</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Users & access</h2>
          <p className="text-[13px] text-slate-500">
            Add the people who can sign in and give each one a role.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Icon
              icon="solar:magnifer-linear"
              width={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search people or roles…"
              className="h-9 w-60 rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <Can permission="hr_roles.create">
            <Button variant="save" size="sm" onClick={() => setDialog({ open: true, user: null })}>
              <Icon icon="solar:user-plus-linear" width={15} className="mr-1.5" />
              Add user
            </Button>
          </Can>
        </div>
      </div>

      {filtered.length ? (
        <UserList
          users={filtered}
          onEdit={can("hr_roles.edit") ? (user) => setDialog({ open: true, user }) : null}
        />
      ) : (
        <p className="px-5 py-12 text-center text-sm text-slate-500">No one matches “{search}”.</p>
      )}

      <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 text-[13px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-300">
        <Icon icon="solar:lightbulb-minimalistic-linear" width={18} className="shrink-0 text-emerald-600" />
        Role changes apply straight away. The person does not need to sign out.
      </div>

      <UserFormDialog
        key={`${dialog.open}-${dialog.user?.id ?? "new"}`}
        open={dialog.open}
        user={dialog.user}
        roles={roles}
        employees={employees}
        onClose={() => setDialog({ open: false, user: null })}
        onSaved={() => {
          setDialog({ open: false, user: null });
          load();
        }}
      />
    </div>
  );
}
