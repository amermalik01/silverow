// app/components/profile/ChangePasswordCard.tsx
"use client";

// "Sign-in & password" on My Profile. When the person signed in with a
// temporary password, this opens by itself and they must change it before
// they can use the rest of the system.

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import PasswordField from "@/app/components/setup/system/users/PasswordField";
import { labelClass, primaryButton, readError, secondaryButton } from "@/app/components/setup/system/users/loginUi";
import { cn } from "@/lib/utils";

type Props = {
  email: string;
  slug: string;
};

function strength(pw: string): { score: number; label: string; tone: string } {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;

  if (score <= 2) return { score, label: "Weak", tone: "bg-rose-500" };
  if (score === 3) return { score, label: "OK", tone: "bg-amber-500" };
  return { score, label: "Strong", tone: "bg-emerald-600" };
}

export default function ChangePasswordCard({ email, slug }: Props) {
  const { data: session, update } = useSession();
  const [mustChange, setMustChange] = useState(Boolean(session?.user?.must_change_password));
  const searchParams = useSearchParams();
  // Opened straight away when sent here to change a temporary password.
  const [open, setOpen] = useState(
    Boolean(searchParams.get("change-password")) || Boolean(session?.user?.must_change_password),
  );

  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch("/api/me/password", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { must_change_password?: boolean } | null) => {
        if (cancelled || !json) return;
        setMustChange(Boolean(json.must_change_password));
        if (json.must_change_password) setOpen(true);
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, []);

  const reset = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (next.length < 8) {
      toast.error("The new password must be at least 8 characters");
      return;
    }
    if (next !== confirm) {
      toast.error("The two new passwords don't match");
      return;
    }

    try {
      setSaving(true);
      const res = await fetch("/api/me/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current_password: current, new_password: next }),
      });

      if (!res.ok) throw new Error(await readError(res, "Could not change your password"));

      const wasForced = mustChange;

      // Refresh the sign-in token (the server re-reads the flag).
      await update();

      toast.success("Your password has been changed");
      reset();
      setMustChange(false);
      setOpen(false);

      if (wasForced) window.location.assign(`/${slug}/profile`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not change your password");
    } finally {
      setSaving(false);
    }
  };

  const s = strength(next);

  return (
    <section
      className={cn(
        "overflow-hidden rounded-2xl border bg-white shadow-2xs dark:bg-[#11161D]",
        mustChange ? "border-amber-300 ring-4 ring-amber-500/10 dark:border-amber-800" : "border-slate-200/90 dark:border-slate-800",
      )}
    >
      {mustChange && (
        <div className="flex items-start gap-3 bg-amber-50 px-4 py-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <Icon icon="tabler:shield-lock" className="mt-0.5 shrink-0 text-xl" />
          <div className="text-sm">
            <p className="font-semibold">Choose your own password</p>
            <p className="text-[13px] opacity-90">
              You signed in with a temporary password. Set a new one to continue using the system.
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
          <Icon icon="tabler:key" width={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Sign-in &amp; password</p>
          <p className="truncate text-xs text-slate-500">Signed in as {email}</p>
        </div>
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className={secondaryButton}>
            <Icon icon="tabler:lock-cog" width={16} />
            Change password
          </button>
        )}
      </div>

      {open && (
        <form onSubmit={submit} className="border-t border-slate-100 p-4 dark:border-slate-800">
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label htmlFor="pw-current" className={labelClass}>
                {mustChange ? "Temporary password" : "Current password"}
              </label>
              <PasswordField
                id="pw-current"
                value={current}
                onChange={setCurrent}
                canGenerate={false}
                autoComplete="current-password"
                placeholder="••••••••"
                required
              />
            </div>
            <div>
              <label htmlFor="pw-new" className={labelClass}>
                New password
              </label>
              <PasswordField id="pw-new" value={next} onChange={setNext} canGenerate={false} required />
              {next && (
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex flex-1 gap-1">
                    {[0, 1, 2, 3, 4].map((i) => (
                      <span
                        key={i}
                        className={cn("h-1 flex-1 rounded-full", i < s.score ? s.tone : "bg-slate-200 dark:bg-slate-700")}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">{s.label}</span>
                </div>
              )}
            </div>
            <div>
              <label htmlFor="pw-confirm" className={labelClass}>
                Repeat new password
              </label>
              <PasswordField id="pw-confirm" value={confirm} onChange={setConfirm} canGenerate={false} required />
              {confirm && confirm !== next && (
                <p className="mt-1 text-[11px] text-rose-600">Doesn&apos;t match</p>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">At least 8 characters. Mixing letters, numbers and a symbol is best.</p>
            <div className="flex gap-2">
              {!mustChange && (
                <button
                  type="button"
                  onClick={() => {
                    reset();
                    setOpen(false);
                  }}
                  className={secondaryButton}
                >
                  Cancel
                </button>
              )}
              <button type="submit" disabled={saving} className={primaryButton}>
                {saving && <Icon icon="tabler:loader-2" width={15} className="animate-spin" />}
                Save new password
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
}
