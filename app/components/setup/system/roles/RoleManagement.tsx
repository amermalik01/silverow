// app/components/setup/system/roles/RoleManagement.tsx
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { RbacCatalog, RbacRole } from "@/types/rbac";

import Can from "@/app/components/shared/Can";

import ConfirmDialog from "./ConfirmDialog";
import PermissionMatrix from "./PermissionMatrix";
import RoleForm from "./RoleForm";

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  const json: T & { error?: string } = await res.json();

  if (!res.ok) throw new Error(json.error ?? "Something went wrong");

  return json;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
}

export default function RoleManagement() {
  const [roles, setRoles] = useState<RbacRole[]>([]);
  const [catalog, setCatalog] = useState<RbacCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadedPermissions, setLoadedPermissions] = useState<{
    roleId: string;
    ids: string[];
  } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [search, setSearch] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<RbacRole | null>(null);
  const [deleting, setDeleting] = useState<RbacRole | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadRoles = useCallback(async () => {
    const json = await getJson<{ data: RbacRole[] }>("/api/setup/roles");
    setRoles(json.data);
    return json.data;
  }, []);

  useEffect(() => {
    const init = async () => {
      try {
        const [list, cat] = await Promise.all([
          loadRoles(),
          getJson<{ data: RbacCatalog }>("/api/setup/permissions"),
        ]);
        setCatalog(cat.data);
        setSelectedId((cur) => cur ?? list[0]?.id ?? null);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load roles");
      } finally {
        setLoading(false);
      }
    };

    init();
  }, [loadRoles]);

  useEffect(() => {
    if (!selectedId) return;

    let active = true;

    getJson<{ permission_ids: string[] }>(`/api/setup/roles/${selectedId}/permissions`)
      .then((json) => {
        if (active) setLoadedPermissions({ roleId: selectedId, ids: json.permission_ids });
      })
      .catch((err: unknown) =>
        toast.error(err instanceof Error ? err.message : "Could not load permissions"),
      );

    return () => {
      active = false;
    };
  }, [selectedId]);

  const selectedRole = roles.find((r) => r.id === selectedId) ?? null;

  const rolePermissions =
    loadedPermissions && loadedPermissions.roleId === selectedId
      ? loadedPermissions.ids
      : null;

  const filteredRoles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q
      ? roles.filter(
          (r) =>
            r.name.toLowerCase().includes(q) ||
            (r.description ?? "").toLowerCase().includes(q),
        )
      : roles;
  }, [roles, search]);

  const guardLeave = (action: () => void) => {
    if (dirty) setPendingLeave(() => action);
    else action();
  };

  const selectRole = (id: string) => {
    if (id === selectedId) return;
    guardLeave(() => {
      setDirty(false);
      setSelectedId(id);
    });
  };

  const openCreate = () =>
    guardLeave(() => {
      setEditing(null);
      setFormOpen(true);
    });

  const handleSaved = async (role: RbacRole) => {
    setFormOpen(false);
    await loadRoles();
    if (!editing) {
      setDirty(false);
      setSelectedId(role.id);
    }
    setEditing(null);
  };

  const handlePermissionsSaved = async (ids: string[]) => {
    if (selectedId) setLoadedPermissions({ roleId: selectedId, ids });
    setDirty(false);
    await loadRoles();
  };

  const handleDirtyChange = useCallback((value: boolean) => setDirty(value), []);

  const confirmDelete = async () => {
    if (!deleting) return;

    try {
      setDeleteBusy(true);

      const res = await fetch(`/api/setup/roles/${deleting.id}`, { method: "DELETE" });
      const json: { error?: string } = await res.json();

      if (!res.ok) throw new Error(json.error ?? "Could not delete role");

      toast.success(`Role "${deleting.name}" deleted`);
      const list = await loadRoles();
      setDirty(false);
      setSelectedId(list[0]?.id ?? null);
      setDeleteOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete role");
    } finally {
      setDeleteBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="grid gap-4 2xl:grid-cols-12">
        <div className="h-[420px] animate-pulse rounded-xl bg-slate-100 2xl:col-span-3 dark:bg-slate-800/50" />
        <div className="h-[420px] animate-pulse rounded-xl bg-slate-100 2xl:col-span-9 dark:bg-slate-800/50" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-red-100 bg-red-50/50 px-6 py-12 text-center dark:border-red-900/40 dark:bg-red-950/20">
        <Icon icon="solar:shield-warning-linear" width={32} className="text-red-500" />
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{error}</p>
        <p className="text-xs text-slate-500">
          You may not have access to roles and permissions. Ask your administrator.
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-4 2xl:grid-cols-12">
      <aside className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm 2xl:col-span-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Roles</h2>
            <p className="text-[11px] text-slate-400">
              {roles.length} {roles.length === 1 ? "role" : "roles"} in your company
            </p>
          </div>
          <Can permission="hr_roles.create">
            <Button variant="save" size="sm" onClick={openCreate}>
              <Icon icon="solar:add-circle-linear" width={15} className="mr-1" />
              New role
            </Button>
          </Can>
        </div>

        {roles.length > 5 && (
          <div className="border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
            <div className="relative">
              <Icon
                icon="solar:magnifer-linear"
                width={14}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search roles…"
                className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs outline-none transition focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
        )}

        <div className="grid max-h-64 flex-1 content-start gap-1 overflow-y-auto p-2 sm:grid-cols-2 lg:grid-cols-3 2xl:max-h-[70vh] 2xl:grid-cols-1">
          {roles.length === 0 && (
            <div className="col-span-full flex flex-col items-center gap-3 px-4 py-12 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600">
                <Icon icon="solar:shield-user-linear" width={24} />
              </span>
              <div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">No roles yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  Create a role such as &quot;Accountant&quot;, then choose what it can do.
                </p>
              </div>
              <Can permission="hr_roles.create">
                <Button variant="save" size="sm" onClick={openCreate}>
                  Create your first role
                </Button>
              </Can>
            </div>
          )}

          {filteredRoles.map((role) => {
            const active = role.id === selectedId;

            return (
              <button
                key={role.id}
                type="button"
                onClick={() => selectRole(role.id)}
                className={cn(
                  "group flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-all duration-150",
                  active
                    ? "border-emerald-200 bg-emerald-50/70 shadow-sm dark:border-emerald-800 dark:bg-emerald-950/30"
                    : "border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-700 dark:hover:bg-slate-800/50",
                )}
              >
                <span
                  className={cn(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold",
                    active
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-100 text-slate-600 group-hover:bg-emerald-100 group-hover:text-emerald-700 dark:bg-slate-800 dark:text-slate-300",
                  )}
                >
                  {initials(role.name) || "R"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span
                      className={cn(
                        "truncate text-[13px] font-semibold",
                        active ? "text-emerald-800 dark:text-emerald-300" : "text-slate-800 dark:text-slate-200",
                      )}
                    >
                      {role.name}
                    </span>
                    {!role.status && (
                      <span className="rounded bg-slate-100 px-1 text-[9px] font-semibold uppercase text-slate-500 dark:bg-slate-800">
                        Off
                      </span>
                    )}
                  </span>
                  {role.description && (
                    <span className="block truncate text-[11px] text-slate-500">{role.description}</span>
                  )}
                  <span className="mt-1.5 flex items-center gap-3 text-[10px] font-medium text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Icon icon="solar:key-minimalistic-linear" width={12} />
                      {role.permission_count} allowed
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Icon icon="solar:user-linear" width={12} />
                      {role.user_count} {role.user_count === 1 ? "user" : "users"}
                    </span>
                  </span>
                </span>
              </button>
            );
          })}

          {roles.length > 0 && filteredRoles.length === 0 && (
            <p className="col-span-full px-3 py-6 text-center text-xs text-slate-400">No role matches “{search}”.</p>
          )}
        </div>
      </aside>

      <section className="min-w-0 2xl:col-span-9">
        {selectedRole && catalog && rolePermissions ? (
          <PermissionMatrix
            key={selectedRole.id}
            role={selectedRole}
            roles={roles}
            catalog={catalog}
            selectedPermissions={rolePermissions}
            onSaved={handlePermissionsSaved}
            onDirtyChange={handleDirtyChange}
            onEdit={() => {
              setEditing(selectedRole);
              setFormOpen(true);
            }}
            onDelete={() => {
              setDeleting(selectedRole);
              setDeleteOpen(true);
            }}
          />
        ) : selectedRole ? (
          <div className="h-[420px] animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/50" />
        ) : (
          <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 px-6 text-center dark:border-slate-700">
            <Icon icon="solar:hand-shake-linear" width={32} className="text-slate-300" />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">Pick a role on the left</p>
            <p className="text-xs text-slate-400">Then tick what that role is allowed to do.</p>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={pendingLeave !== null}
        title="Leave without saving?"
        description={`You ticked or unticked boxes for ${selectedRole?.name ?? "this role"} but did not press Save. If you leave now, those changes will be lost.`}
        confirmLabel="Leave and lose changes"
        onCancel={() => setPendingLeave(null)}
        onConfirm={() => {
          const action = pendingLeave;
          setPendingLeave(null);
          action?.();
        }}
      />

      <RoleForm
        key={`${formOpen}-${editing?.id ?? "new"}`}
        open={formOpen}
        role={editing}
        onClose={() => {
          setFormOpen(false);
          setEditing(null);
        }}
        onSaved={handleSaved}
      />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/10 text-red-600">
              <Icon icon="solar:trash-bin-minimalistic-linear" width={20} />
            </div>
            <DialogTitle>Delete “{deleting?.name}”?</DialogTitle>
            <DialogDescription>
              The role and its permissions will be removed. This cannot be undone.
              {deleting && deleting.user_count > 0 &&
                ` It is still given to ${deleting.user_count} ${deleting.user_count === 1 ? "user" : "users"}, so remove it from them first.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="post" size="sm" onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="error"
              size="sm"
              disabled={deleteBusy || (deleting?.user_count ?? 0) > 0}
              onClick={confirmDelete}
            >
              {deleteBusy ? "Deleting..." : "Delete role"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
