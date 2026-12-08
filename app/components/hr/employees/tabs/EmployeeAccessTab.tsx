// app/components/hr/employees/tabs/EmployeeAccessTab.tsx

"use client";

// New employee only: "Give this employee a login". Saving the employee
// creates the login in the same step (roles from Setup → Roles).

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import PasswordField from "@/app/components/setup/system/users/PasswordField";
import RolePicker from "@/app/components/setup/system/users/RolePicker";
import { fetchRoles } from "@/app/components/setup/system/users/loginUi";
import type { RbacRole } from "@/types/rbac";

import { SwitchPill, cardClass, fieldRowClass, inputClass, labelClass } from "./employeeFormKit";

export type EmployeeAccessState = {
  enable_login: boolean;
  email: string;
  password: string;
  role_ids: string[];
};

type Props = {
  access: EmployeeAccessState;
  setAccess: React.Dispatch<React.SetStateAction<EmployeeAccessState>>;
  /** Work email (or email) of the employee, used to prefill the login email. */
  suggestedEmail?: string;
  isReadonly?: boolean;
};

export default function EmployeeAccessTab({ access, setAccess, suggestedEmail, isReadonly = false }: Props) {
  const [roles, setRoles] = useState<RbacRole[] | null>(null);

  const update = (patch: Partial<EmployeeAccessState>) => setAccess((current) => ({ ...current, ...patch }));

  useEffect(() => {
    if (access.enable_login && roles === null) {
      fetchRoles().then(setRoles, () => setRoles([]));
    }
  }, [access.enable_login, roles]);

  const toggle = (next: boolean) =>
    update({
      enable_login: next,
      ...(next && !access.email.trim() && suggestedEmail ? { email: suggestedEmail } : {}),
    });

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section className={cardClass}>
        <div className="mb-3.5 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Icon icon="tabler:lock-access" className="shrink-0 text-2xl text-emerald-800 dark:text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold text-black dark:text-slate-100">Give this employee a login</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Lets them sign in. You can also do this later from the employee record.
              </p>
            </div>
          </div>
          <SwitchPill
            checked={access.enable_login}
            disabled={isReadonly}
            onChange={toggle}
            label={access.enable_login ? "Yes" : "No"}
          />
        </div>

        {access.enable_login ? (
          <div className="grid grid-cols-1 items-start gap-y-3">
            <div className={fieldRowClass}>
              <label className={labelClass}>
                Sign-in email <span className="ml-1 text-red-500">*</span>
              </label>
              <div className="sm:col-span-2">
                <input
                  type="email"
                  value={access.email}
                  disabled={isReadonly}
                  onChange={(e) => update({ email: e.target.value })}
                  className={inputClass}
                  placeholder="employee@company.com"
                  autoComplete="off"
                />
              </div>
            </div>

            <div className={fieldRowClass}>
              <label className={labelClass}>
                Temporary password <span className="ml-1 text-red-500">*</span>
              </label>
              <div className="sm:col-span-2">
                <PasswordField
                  id="new-employee-password"
                  value={access.password}
                  onChange={(password) => update({ password })}
                />
              </div>
            </div>

            <div>
              <p className={`${labelClass} mb-1`}>Roles</p>
              <p className="mb-2 text-[11px] text-slate-500">
                What they can see and do. Pick one or more.
              </p>
              {roles === null ? (
                <div className="h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
              ) : (
                <RolePicker roles={roles} value={access.role_ids} onChange={(role_ids) => update({ role_ids })} />
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/60 px-3 py-4 text-center text-[12px] text-slate-500 dark:border-slate-700 dark:bg-slate-900/40">
            No login. Switch on to let this employee sign in.
          </div>
        )}
      </section>

      <section className={`${cardClass} text-[12px] text-slate-600 dark:text-slate-400`}>
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-black dark:text-slate-100">
          <Icon icon="tabler:info-circle" className="text-2xl text-emerald-800 dark:text-emerald-400" />
          How it works
        </div>
        <ul className="list-disc space-y-1 pl-5">
          <li>The login is created when you save the employee.</li>
          <li>Share the temporary password privately. They must choose their own at first sign-in.</li>
          <li>Roles decide what they can open. Without a role they can only see their profile.</li>
          <li>Later changes (roles, password, block) are on the employee&apos;s General tab or in Setup → Users &amp; Access.</li>
        </ul>
      </section>
    </div>
  );
}
