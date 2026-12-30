// app/components/setup/system/users/UserManagement.tsx
"use client";

// Setup → Human Resource Setup → Users & Access.
// The one place to see and manage every login in the company.

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { cn } from "@/lib/utils";
import type { EmployeeOption, RbacRole, RbacUser } from "@/types/rbac";

import ResetPasswordModal from "./ResetPasswordModal";
import UserList from "./UserList";
import UserLoginModal, { type PresetEmployee } from "./UserLoginModal";
import { cardClass, fetchRoles, initials, primaryButton, readError, smallButton } from "./loginUi";

type UsersResponse = {
  data: RbacUser[];
  employees: EmployeeOption[];
  me?: { id: string; is_admin: boolean };
  error?: string;
};

type Filter = "all" | "admins" | "no_role" | "blocked" | "no_login";

const FILTERS: { id: Filter; label: string; icon: string }[] = [
  { id: "all", label: "All logins", icon: "tabler:users" },
  { id: "admins", label: "Company admins", icon: "tabler:crown" },
  { id: "no_role", label: "No role", icon: "tabler:alert-triangle" },
  { id: "blocked", label: "Blocked", icon: "tabler:lock" },
  { id: "no_login", label: "Employees without login", icon: "tabler:user-question" },
];

function Kpi({
  icon,
  label,
  value,
  tone,
  onClick,
  active,
}: {
  icon: string;
  label: string;
  value: number;
  tone: string;
  onClick: () => void;
  active: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        cardClass,
        "group flex items-center gap-3 p-4 text-left transition hover:border-emerald-300 hover:shadow-sm",
        active && "border-emerald-400 ring-2 ring-emerald-500/15",
      )}
    >
      <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", tone)}>
        <Icon icon={icon} width={20} />
      </span>
      <span className="min-w-0">
        <span className="block text-[11px] font-medium tracking-wide text-slate-500">{label}</span>
        <span className="block text-xl font-bold text-slate-900 dark:text-white">{value}</span>
      </span>
      <Icon
        icon="tabler:arrow-up-right"
        width={15}
        className="ml-auto text-slate-300 opacity-0 transition group-hover:opacity-100"
      />
    </button>
  );
}

export default function UserManagement() {
  const { can, isAdmin } = usePermissions();

  const [users, setUsers] = useState<RbacUser[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [roles, setRoles] = useState<RbacRole[]>([]);
  const [me, setMe] = useState<{ id: string; is_admin: boolean }>({ id: "", is_admin: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const [editor, setEditor] = useState<{ open: boolean; user: RbacUser | null; preset: PresetEmployee | null }>({
    open: false,
    user: null,
    preset: null,
  });
  const [resetFor, setResetFor] = useState<RbacUser | null>(null);
  const [statusFor, setStatusFor] = useState<RbacUser | null>(null);
  const [mfaFor, setMfaFor] = useState<RbacUser | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [usersRes, roleList] = await Promise.all([fetch("/api/setup/users", { cache: "no-store" }), fetchRoles()]);

      if (!usersRes.ok) throw new Error(await readError(usersRes, "Could not load logins"));

      const json: UsersResponse = await usersRes.json();

      setUsers(json.data);
      setEmployees(json.employees);
      if (json.me) setMe(json.me);
      setRoles(roleList);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load logins");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const meIsAdmin = me.is_admin || isAdmin;
  const canCreate = can("hr_roles.create");
  const canEdit = can("hr_roles.edit");

  const withoutLogin = useMemo(
    () => employees.filter((e) => !e.user_id && (e.status ?? "active") === "active"),
    [employees],
  );

  const counts = useMemo(
    () => ({
      all: users.length,
      active: users.filter((u) => u.status === "active").length,
      admins: users.filter((u) => u.is_admin).length,
      no_role: users.filter((u) => !u.is_admin && u.roles.length === 0).length,
      blocked: users.filter((u) => u.status !== "active").length,
      no_login: withoutLogin.length,
    }),
    [users, withoutLogin],
  );

  const q = search.trim().toLowerCase();

  const visibleUsers = useMemo(() => {
    const byFilter = users.filter((u) => {
      if (filter === "admins") return u.is_admin;
      if (filter === "no_role") return !u.is_admin && u.roles.length === 0;
      if (filter === "blocked") return u.status !== "active";
      return true;
    });

    if (!q) return byFilter;

    return byFilter.filter((u) =>
      [u.name, u.email, u.employee_name, u.employee_code, ...u.roles.map((r) => r.name)]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [users, filter, q]);

  const visibleEmployees = useMemo(
    () =>
      q
        ? withoutLogin.filter((e) =>
            [e.name, e.employee_code, e.email].filter(Boolean).some((v) => String(v).toLowerCase().includes(q)),
          )
        : withoutLogin,
    [withoutLogin, q],
  );

  const toggleStatus = async (user: RbacUser) => {
    const next = user.status === "active" ? "inactive" : "active";

    try {
      setBusyId(user.id);
      const res = await fetch(`/api/setup/users/${user.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });

      if (!res.ok) throw new Error(await readError(res, "Could not change sign-in"));

      toast.success(next === "active" ? `${user.name || user.email} can sign in again` : `${user.name || user.email} is blocked`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change sign-in");
    } finally {
      setBusyId(null);
      setStatusFor(null);
    }
  };

  const resetMfa = async (user: RbacUser) => {
    try {
      setBusyId(user.id);
      const res = await fetch(`/api/setup/users/${user.id}/mfa`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res, "Could not reset two-factor authentication"));
      toast.success(`Two-factor authentication is off for ${user.name || user.email}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reset two-factor authentication");
    } finally {
      setBusyId(null);
      setMfaFor(null);
    }
  };

  const unlock = async (user: RbacUser) => {
    try {
      setBusyId(user.id);
      const res = await fetch(`/api/setup/users/${user.id}/unlock`, { method: "POST" });
      if (!res.ok) throw new Error(await readError(res, "Could not unlock the login"));
      toast.success(`${user.name || user.email} can sign in again`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not unlock the login");
    } finally {
      setBusyId(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[76px] animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800/50" />
          ))}
        </div>
        <div className="h-[320px] animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800/50" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-red-100 bg-red-50/50 px-6 py-12 text-center dark:border-red-900/40 dark:bg-red-950/20">
        <Icon icon="tabler:shield-x" width={32} className="text-red-500" />
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi
          icon="tabler:login-2"
          label="Logins"
          value={counts.all}
          tone="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
          onClick={() => setFilter("all")}
          active={filter === "all"}
        />
        <Kpi
          icon="tabler:crown"
          label="Company admins"
          value={counts.admins}
          tone="bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
          onClick={() => setFilter("admins")}
          active={filter === "admins"}
        />
        <Kpi
          icon="tabler:alert-triangle"
          label="Without a role"
          value={counts.no_role}
          tone="bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300"
          onClick={() => setFilter("no_role")}
          active={filter === "no_role"}
        />
        <Kpi
          icon="tabler:user-question"
          label="Employees without login"
          value={counts.no_login}
          tone="bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300"
          onClick={() => setFilter("no_login")}
          active={filter === "no_login"}
        />
      </div>

      <div className={cn(cardClass, "overflow-hidden")}>
        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
          <div className="flex flex-wrap gap-1 rounded-xl border border-[#d5e2d2] bg-[#eef3ec] p-1 dark:border-slate-700 dark:bg-slate-900">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                  filter === f.id
                    ? "bg-[#d5e2d2] text-[#36543b] dark:bg-emerald-900/50 dark:text-emerald-200"
                    : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200",
                )}
              >
                <Icon icon={f.icon} width={14} />
                {f.label}
                <span className="rounded-md bg-white/70 px-1.5 text-[10px] font-bold dark:bg-slate-800">
                  {f.id === "all" ? counts.all : counts[f.id]}
                </span>
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Icon
                icon="tabler:search"
                width={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, email or role…"
                className="h-10 w-64 rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            {canCreate && (
              <button
                type="button"
                onClick={() => setEditor({ open: true, user: null, preset: null })}
                className={primaryButton}
              >
                <Icon icon="tabler:user-plus" width={16} />
                Create login
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        {filter === "no_login" ? (
          visibleEmployees.length ? (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleEmployees.map((emp) => (
                <div key={emp.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-xs font-bold text-sky-700 dark:bg-sky-950/40 dark:text-sky-300">
                    {initials(emp.name) || "E"}
                  </span>
                  <div className="min-w-[200px] flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{emp.name}</p>
                    <p className="text-xs text-slate-500">
                      {[emp.employee_code, emp.email].filter(Boolean).join(" · ") || "No email on record"}
                    </p>
                  </div>
                  {canCreate && (
                    <button
                      type="button"
                      onClick={() =>
                        setEditor({
                          open: true,
                          user: null,
                          preset: { id: emp.id, name: emp.name, email: emp.email },
                        })
                      }
                      className={cn(smallButton, "border-emerald-200 text-emerald-800")}
                    >
                      <Icon icon="tabler:user-plus" width={14} />
                      Create login
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="px-5 py-12 text-center text-sm text-slate-500">
              {q ? `No employee matches “${search}”.` : "Every active employee has a login."}
            </p>
          )
        ) : visibleUsers.length ? (
          <UserList
            users={visibleUsers}
            meId={me.id}
            meIsAdmin={meIsAdmin}
            onEdit={canEdit ? (user) => setEditor({ open: true, user, preset: null }) : null}
            onResetPassword={canEdit ? setResetFor : null}
            onToggleStatus={canEdit ? setStatusFor : null}
            onResetMfa={canEdit ? setMfaFor : null}
            onUnlock={canEdit ? (user) => void unlock(user) : null}
            busyId={busyId}
          />
        ) : (
          <p className="px-5 py-12 text-center text-sm text-slate-500">
            {q ? `No one matches “${search}”.` : "Nothing in this view."}
          </p>
        )}

        <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-[12px] text-slate-600 dark:border-slate-800 dark:bg-slate-950/30 dark:text-slate-300">
          <Icon icon="tabler:bulb" width={17} className="shrink-0 text-emerald-700" />
          Company admins have full access. Everyone else can only do what their roles allow. Role changes apply
          straight away.
        </div>
      </div>

      {editor.open && (
        <UserLoginModal
          key={`${editor.user?.id ?? "new"}-${editor.preset?.id ?? ""}`}
          open
          user={editor.user}
          roles={roles}
          employees={employees}
          presetEmployee={editor.preset}
          actor={{ id: me.id, isAdmin: meIsAdmin }}
          onClose={() => setEditor({ open: false, user: null, preset: null })}
          onSaved={() => {
            setEditor({ open: false, user: null, preset: null });
            void load();
          }}
        />
      )}

      {resetFor && (
        <ResetPasswordModal
          key={resetFor.id}
          open
          user={resetFor}
          onClose={() => setResetFor(null)}
          onDone={() => void load()}
        />
      )}

      <GeneralConfirmModal
        isOpen={Boolean(statusFor)}
        title={statusFor?.status === "active" ? "Block sign-in?" : "Allow sign-in?"}
        message={
          statusFor?.status === "active"
            ? `${statusFor?.name || statusFor?.email} will lose access at once and can't sign in until you allow it again.`
            : `${statusFor?.name || statusFor?.email} will be able to sign in again.`
        }
        loading={Boolean(busyId)}
        onCancel={() => setStatusFor(null)}
        onConfirm={() => statusFor && void toggleStatus(statusFor)}
      />

      <GeneralConfirmModal
        isOpen={Boolean(mfaFor)}
        title="Reset two-factor authentication?"
        message={`${mfaFor?.name || mfaFor?.email} is signed out everywhere and signs in with the password only, then sets up two-factor again (required if the company asks for it). Only do this when they have lost their phone and their recovery codes.`}
        loading={Boolean(busyId)}
        onCancel={() => setMfaFor(null)}
        onConfirm={() => mfaFor && void resetMfa(mfaFor)}
      />
    </div>
  );
}
