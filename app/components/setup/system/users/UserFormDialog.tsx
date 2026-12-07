// app/components/setup/system/users/UserFormDialog.tsx
"use client";

import { useState } from "react";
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
import type { EmployeeOption, RbacRole, RbacUser } from "@/types/rbac";

import RolePicker from "./RolePicker";

type Props = {
  open: boolean;
  user: RbacUser | null;
  roles: RbacRole[];
  employees: EmployeeOption[];
  onClose: () => void;
  onSaved: () => void;
};

const inputClass =
  "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900";
const labelClass = "text-xs font-semibold text-slate-700 dark:text-slate-300";

export default function UserFormDialog({ open, user, roles, employees, onClose, onSaved }: Props) {
  const [name, setName] = useState(user?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [employeeId, setEmployeeId] = useState(user?.employee_id ?? "");
  const [roleIds, setRoleIds] = useState<string[]>(user?.roles.map((r) => r.id) ?? []);
  const [active, setActive] = useState(user ? user.status === "active" : true);
  const [saving, setSaving] = useState(false);

  const pickEmployee = (id: string) => {
    setEmployeeId(id);
    const emp = employees.find((e) => e.id === id);
    if (emp && !name.trim()) setName(emp.name);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      setSaving(true);

      const body = {
        name,
        email,
        password,
        employee_id: employeeId || null,
        role_ids: roleIds,
        ...(user ? { status: active ? "active" : "inactive" } : {}),
      };

      const res = await fetch(user ? `/api/setup/users/${user.id}` : "/api/setup/users", {
        method: user ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json: { error?: string } = await res.json();

      if (!res.ok) throw new Error(json.error ?? "Could not save user");

      toast.success(user ? `${name} updated` : `${name} can now sign in`);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save user");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto rounded-2xl">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600">
              <Icon icon={user ? "solar:user-check-linear" : "solar:user-plus-linear"} width={20} />
            </div>
            <DialogTitle>{user ? "Edit user" : "Add a user"}</DialogTitle>
            <DialogDescription>
              A user is someone who can sign in. Their roles decide what they can see and do.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="user-employee" className={labelClass}>
                Link to an employee <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <select
                id="user-employee"
                value={employeeId}
                onChange={(e) => pickEmployee(e.target.value)}
                className={inputClass}
              >
                <option value="">Not linked</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id} disabled={Boolean(emp.user_id) && emp.user_id !== user?.id}>
                    {emp.name}
                    {emp.employee_code ? ` (${emp.employee_code})` : ""}
                    {emp.user_id && emp.user_id !== user?.id ? " – already has a login" : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="user-name" className={labelClass}>
                Full name <span className="text-red-500">*</span>
              </label>
              <input
                id="user-name"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Sara Khan"
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="user-email" className={labelClass}>
                Email (used to sign in) <span className="text-red-500">*</span>
              </label>
              <input
                id="user-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="sara@company.com"
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="user-password" className={labelClass}>
                {user ? "New password" : "Password"}{" "}
                {user ? (
                  <span className="font-normal text-slate-400">(leave empty to keep the current one)</span>
                ) : (
                  <span className="text-red-500">*</span>
                )}
              </label>
              <input
                id="user-password"
                type="password"
                autoComplete="new-password"
                required={!user}
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className={inputClass}
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className={labelClass}>Roles</p>
            <p className="text-xs text-slate-500">
              Tick one or more. If a person has two roles, they can do everything both roles allow.
            </p>
            <RolePicker roles={roles} value={roleIds} onChange={setRoleIds} />
          </div>

          {user && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 px-3.5 py-3 dark:border-slate-700">
              <input
                type="checkbox"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
                className="mt-0.5 size-4 accent-emerald-600"
              />
              <span>
                <span className="block text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Can sign in
                </span>
                <span className="block text-xs text-slate-500">
                  Untick to block this person. They are signed out at once.
                </span>
              </span>
            </label>
          )}

          <DialogFooter className="gap-2">
            <Button type="button" variant="post" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="save" size="sm" disabled={saving}>
              {saving ? "Saving..." : user ? "Save" : "Add user"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
