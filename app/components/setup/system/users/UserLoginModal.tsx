// app/components/setup/system/users/UserLoginModal.tsx
"use client";

// One modal to create or edit a login. Used by Setup → Users & Access and by
// the Login card on an employee record.

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import type { EmployeeOption, RbacRole, RbacUser } from "@/types/rbac";

import LoginModalShell from "./LoginModalShell";
import PasswordField from "./PasswordField";
import RolePicker from "./RolePicker";
import { inputClass, labelClass, primaryButton, readError, secondaryButton } from "./loginUi";

export type PresetEmployee = { id: string; name: string; email?: string | null };

type Props = {
  open: boolean;
  /** null = create a new login. */
  user: RbacUser | null;
  roles: RbacRole[];
  /** Employees to link to. Not needed when `presetEmployee` is given. */
  employees?: EmployeeOption[];
  /** Create/edit from an employee record: the link is fixed. */
  presetEmployee?: PresetEmployee | null;
  /** The person using the screen. */
  actor: { id: string; isAdmin: boolean };
  onClose: () => void;
  onSaved: () => void;
};

function Switch({
  checked,
  onChange,
  disabled,
  title,
  hint,
  icon,
  tone = "emerald",
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  title: string;
  hint: string;
  icon: string;
  tone?: "emerald" | "amber";
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "flex w-full items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-60",
        checked
          ? tone === "amber"
            ? "border-amber-300 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30"
            : "border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30"
          : "border-slate-200 hover:border-slate-300 dark:border-slate-700",
      )}
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg",
          checked
            ? tone === "amber"
              ? "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300"
              : "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300"
            : "bg-slate-100 text-slate-500 dark:bg-slate-800",
        )}
      >
        <Icon icon={icon} width={17} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</span>
        <span className="block text-xs text-slate-500">{hint}</span>
      </span>
      <span
        className={cn(
          "relative mt-1 inline-flex h-5 w-9 shrink-0 rounded-full transition",
          checked ? (tone === "amber" ? "bg-amber-500" : "bg-emerald-600") : "bg-slate-300 dark:bg-slate-600",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-4 rounded-full bg-white shadow transition-all",
            checked ? "left-[18px]" : "left-0.5",
          )}
        />
      </span>
    </button>
  );
}

export default function UserLoginModal({
  open,
  user,
  roles,
  employees = [],
  presetEmployee = null,
  actor,
  onClose,
  onSaved,
}: Props) {
  const editing = Boolean(user);
  const isSelf = user?.id === actor.id;

  const [employeeId, setEmployeeId] = useState(user?.employee_id ?? presetEmployee?.id ?? "");
  const [name, setName] = useState(user?.name ?? presetEmployee?.name ?? "");
  const [email, setEmail] = useState(user?.email ?? presetEmployee?.email ?? "");
  const [password, setPassword] = useState("");
  const [temporary, setTemporary] = useState(true);
  const [roleIds, setRoleIds] = useState<string[]>(user?.roles.map((r) => r.id) ?? []);
  const [companyAdmin, setCompanyAdmin] = useState(Boolean(user?.admin_flag));
  const [active, setActive] = useState(user ? user.status === "active" : true);
  const [saving, setSaving] = useState(false);

  // Full access that comes from a system role, not from the switch.
  const adminViaRole = Boolean(user?.is_admin) && !user?.admin_flag;

  const pickEmployee = (id: string) => {
    setEmployeeId(id);
    const emp = employees.find((e) => e.id === id);
    if (!emp) return;
    if (!name.trim()) setName(emp.name);
    if (!email.trim() && emp.email) setEmail(emp.email);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!editing && password.length < 8) {
      toast.error("Set a password of at least 8 characters");
      return;
    }

    try {
      setSaving(true);

      const body = {
        name: name.trim(),
        email: email.trim(),
        password,
        employee_id: employeeId || null,
        role_ids: roleIds,
        must_change_password: temporary,
        ...(actor.isAdmin ? { is_company_admin: companyAdmin } : {}),
        ...(user ? { status: active ? "active" : "inactive" } : {}),
      };

      const res = await fetch(user ? `/api/setup/users/${user.id}` : "/api/setup/users", {
        method: user ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) throw new Error(await readError(res, "Could not save the login"));

      toast.success(user ? `Login for ${body.name} updated` : `${body.name} can now sign in`);
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the login");
    } finally {
      setSaving(false);
    }
  };

  const lockedEmployee = Boolean(presetEmployee);

  return (
    <LoginModalShell
      open={open}
      onClose={onClose}
      icon={editing ? "tabler:user-cog" : "tabler:user-plus"}
      title={editing ? `Login · ${user?.name || user?.email}` : "Create login"}
      subtitle="A login lets a person sign in. Their roles decide what they can see and do."
      onSubmit={submit}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={primaryButton}>
            {saving && <Icon icon="tabler:loader-2" width={15} className="animate-spin" />}
            {saving ? "Saving..." : editing ? "Save changes" : "Create login"}
          </button>
        </>
      }
    >
      {/* Who */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label htmlFor="login-employee" className={labelClass}>
            Employee <span className="font-normal text-slate-400">(optional)</span>
          </label>
          {lockedEmployee ? (
            <div className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              <Icon icon="tabler:id-badge-2" width={16} className="text-emerald-700" />
              {presetEmployee?.name}
              <Icon icon="tabler:lock" width={13} className="ml-auto text-slate-400" />
            </div>
          ) : (
            <select
              id="login-employee"
              value={employeeId}
              onChange={(e) => pickEmployee(e.target.value)}
              className={inputClass}
            >
              <option value="">Not linked to an employee</option>
              {employees.map((emp) => {
                const taken = Boolean(emp.user_id) && emp.user_id !== user?.id;
                return (
                  <option key={emp.id} value={emp.id} disabled={taken}>
                    {emp.name}
                    {emp.employee_code ? ` (${emp.employee_code})` : ""}
                    {taken ? " – already has a login" : ""}
                  </option>
                );
              })}
            </select>
          )}
        </div>

        <div>
          <label htmlFor="login-name" className={labelClass}>
            Full name <span className="text-red-500">*</span>
          </label>
          <input
            id="login-name"
            required
            minLength={2}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Sara Khan"
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="login-email" className={labelClass}>
            Sign-in email <span className="text-red-500">*</span>
          </label>
          <input
            id="login-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="sara@company.com"
            className={inputClass}
          />
        </div>
      </div>

      {/* Password */}
      <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
        <label htmlFor="login-password" className={labelClass}>
          {editing ? "New password" : "Temporary password"}{" "}
          {editing ? (
            <span className="font-normal text-slate-400">(leave empty to keep the current one)</span>
          ) : (
            <span className="text-red-500">*</span>
          )}
        </label>
        <PasswordField id="login-password" value={password} onChange={setPassword} required={!editing} />
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            checked={temporary}
            onChange={(e) => setTemporary(e.target.checked)}
            className="size-4 accent-emerald-700"
          />
          Ask them to choose their own password at first sign-in
        </label>
      </div>

      {/* Roles */}
      <div>
        <p className={labelClass}>Roles</p>
        <p className="mb-2 text-xs text-slate-500">
          Tick one or more. A person with two roles can do everything both roles allow.
        </p>
        <RolePicker roles={roles} value={roleIds} onChange={setRoleIds} />
      </div>

      {/* Access switches */}
      <div className="grid gap-2.5">
        {actor.isAdmin && (
          <Switch
            checked={companyAdmin}
            onChange={setCompanyAdmin}
            disabled={isSelf && companyAdmin}
            tone="amber"
            icon="tabler:crown"
            title="Company admin"
            hint={
              isSelf && companyAdmin
                ? "You can't remove your own company admin access."
                : adminViaRole
                  ? "Already has full access through a system role."
                  : "Full access to every module and all settings. Roles are ignored."
            }
          />
        )}
        {editing && (
          <Switch
            checked={active}
            onChange={setActive}
            disabled={isSelf}
            icon="tabler:login-2"
            title="Can sign in"
            hint={isSelf ? "You can't block your own sign-in." : "Turn off to block this person. They lose access at once."}
          />
        )}
      </div>
    </LoginModalShell>
  );
}
