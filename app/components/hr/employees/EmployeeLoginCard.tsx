// app/components/hr/employees/EmployeeLoginCard.tsx
"use client";

// Read-only view of an employee's login with quick actions. All changes go
// through the same modals as Setup → Users & Access.

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";
import ResetPasswordModal from "@/app/components/setup/system/users/ResetPasswordModal";
import UserLoginModal from "@/app/components/setup/system/users/UserLoginModal";
import { LoginStatusBadge, RoleChips } from "@/app/components/setup/system/users/UserList";
import { fetchRoles, formatLastSignIn, readError, smallButton } from "@/app/components/setup/system/users/loginUi";
import { cn } from "@/lib/utils";

import {
  lookCardClass,
  lookCardDescriptionClass,
  lookCardHeaderClass,
  lookCardIconClass,
  lookCardTitleClass,
  lookIcon,
} from "./employeeLook";
import type { RbacRole, RbacUser } from "@/types/rbac";

export type LoginCan = { view: boolean; create: boolean; edit: boolean; admin: boolean };

type LoginResponse = { data: RbacUser | null; can: LoginCan; me: { id: string }; error?: string };

type Props = {
  employeeId: string;
  employeeName: string;
  employeeEmail?: string | null;
  slug: string;
  /** Change this to reload (e.g. after the record blocks the login). */
  refreshKey?: number;
  onLoaded?: (login: RbacUser | null, can: LoginCan) => void;
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 items-start gap-1 sm:grid-cols-3 sm:items-center sm:gap-3">
      <span className="text-sm font-medium text-black dark:text-slate-400">{label}</span>
      <div className="min-w-0 sm:col-span-2">{children}</div>
    </div>
  );
}

export default function EmployeeLoginCard({
  employeeId,
  employeeName,
  employeeEmail,
  slug,
  refreshKey = 0,
  onLoaded,
}: Props) {
  const [login, setLogin] = useState<RbacUser | null>(null);
  const [can, setCan] = useState<LoginCan>({ view: false, create: false, edit: false, admin: false });
  const [meId, setMeId] = useState("");
  const [loading, setLoading] = useState(true);
  const [roles, setRoles] = useState<RbacRole[] | null>(null);

  const [modal, setModal] = useState<"edit" | "create" | "reset" | "status" | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/hr/employees/${employeeId}/login`, { cache: "no-store" });
      if (!res.ok) throw new Error(await readError(res, "Could not load login"));
      const json: LoginResponse = await res.json();
      setLogin(json.data);
      setCan(json.can);
      setMeId(json.me.id);
      onLoaded?.(json.data, json.can);
    } catch {
      setLogin(null);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employeeId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const openEditor = async (kind: "edit" | "create") => {
    if (roles === null) setRoles(await fetchRoles());
    setModal(kind);
  };

  const toggleStatus = async () => {
    if (!login) return;
    const next = login.status === "active" ? "inactive" : "active";

    try {
      setBusy(true);
      const res = await fetch(`/api/setup/users/${login.id}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) throw new Error(await readError(res, "Could not change sign-in"));
      toast.success(next === "active" ? "Sign-in allowed" : "Sign-in blocked");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change sign-in");
    } finally {
      setBusy(false);
      setModal(null);
    }
  };

  const protectedAdmin = Boolean(login?.is_admin) && !can.admin;
  const isMe = login?.id === meId;
  const active = login?.status === "active";

  return (
    <section className={`${lookCardClass} h-full`}>
      {/* Title bar like the other General tab cards (Access & Other beside it) */}
      <div className={lookCardHeaderClass}>
        <div className="flex min-w-0 items-center gap-2">
          <Icon icon={lookIcon("tabler:lock-access")} className={lookCardIconClass} />
          <div className="min-w-0">
            <h3 className={lookCardTitleClass}>Login &amp; Access</h3>
            <p className={lookCardDescriptionClass}>Sign-in account and roles. Managed in Users &amp; Access.</p>
          </div>
        </div>
        {can.view && (
          <Link
            href={`/${slug}/setup/hr?tab=users`}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 hover:underline dark:text-emerald-400"
          >
            Users &amp; Access
            <Icon icon="tabler:arrow-up-right" width={13} />
          </Link>
        )}
      </div>

      <div className="p-5">

      {loading ? (
        <div className="space-y-2">
          <div className="h-5 w-2/3 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          <div className="h-5 w-1/2 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
        </div>
      ) : !login ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-5 text-center dark:border-slate-700 dark:bg-slate-900/40">
          <span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800">
            <Icon icon="tabler:user-off" width={20} />
          </span>
          <p className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">No login yet</p>
          <p className="text-[11px] text-slate-500">This employee can&apos;t sign in to the system.</p>
          {can.create && (
            <button
              type="button"
              onClick={() => void openEditor("create")}
              className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-800 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-900"
            >
              <Icon icon="tabler:user-plus" width={15} />
              Create login
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-y-3">
          <Row label="Status">
            <LoginStatusBadge user={login} />
          </Row>
          <Row label="Sign-in email">
            <span className="break-all text-sm text-slate-800 dark:text-slate-200">{login.email}</span>
          </Row>
          <Row label="Roles">
            <RoleChips user={login} compact />
          </Row>
          <Row label="Last sign-in">
            <span className="text-sm text-slate-600 dark:text-slate-300">{formatLastSignIn(login.last_login_at)}</span>
          </Row>

          {can.edit && (
            <div className="flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
              <button
                type="button"
                onClick={() => void openEditor("edit")}
                disabled={protectedAdmin}
                className={smallButton}
              >
                <Icon icon="tabler:edit" width={14} />
                Edit login
              </button>
              <button
                type="button"
                onClick={() => setModal("reset")}
                disabled={protectedAdmin}
                className={smallButton}
              >
                <Icon icon="tabler:key" width={14} />
                Reset password
              </button>
              <button
                type="button"
                onClick={() => setModal("status")}
                disabled={isMe || protectedAdmin || busy}
                title={isMe ? "You can't block yourself" : undefined}
                className={cn(smallButton, active ? "hover:border-rose-300 hover:text-rose-700" : "border-emerald-200 text-emerald-800")}
              >
                <Icon icon={active ? "tabler:lock" : "tabler:lock-open"} width={14} />
                {active ? "Block sign-in" : "Allow sign-in"}
              </button>
            </div>
          )}
        </div>
      )}
      </div>

      {(modal === "edit" || modal === "create") && (
        <UserLoginModal
          open
          user={modal === "edit" ? login : null}
          roles={roles ?? []}
          presetEmployee={{ id: employeeId, name: employeeName, email: employeeEmail }}
          actor={{ id: meId, isAdmin: can.admin }}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            void load();
          }}
        />
      )}

      {modal === "reset" && login && (
        <ResetPasswordModal open user={login} onClose={() => setModal(null)} onDone={() => void load()} />
      )}

      <GeneralConfirmModal
        isOpen={modal === "status"}
        title={active ? "Block sign-in?" : "Allow sign-in?"}
        message={
          active
            ? `${employeeName} will lose access at once and can't sign in until you allow it again.`
            : `${employeeName} will be able to sign in again.`
        }
        loading={busy}
        onCancel={() => setModal(null)}
        onConfirm={() => void toggleStatus()}
      />
    </section>
  );
}
