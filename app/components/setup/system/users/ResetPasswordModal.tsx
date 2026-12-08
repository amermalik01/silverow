// app/components/setup/system/users/ResetPasswordModal.tsx
"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import LoginModalShell from "./LoginModalShell";
import PasswordField from "./PasswordField";
import { labelClass, primaryButton, readError, secondaryButton } from "./loginUi";

type Props = {
  open: boolean;
  user: { id: string; name: string | null; email: string } | null;
  onClose: () => void;
  onDone?: () => void;
};

export default function ResetPasswordModal({ open, user, onClose, onDone }: Props) {
  const [password, setPassword] = useState("");
  const [temporary, setTemporary] = useState(true);
  const [saving, setSaving] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    if (password.length < 8) {
      toast.error("Use at least 8 characters");
      return;
    }

    try {
      setSaving(true);
      const res = await fetch(`/api/setup/users/${user.id}/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password, must_change_password: temporary }),
      });

      if (!res.ok) throw new Error(await readError(res, "Could not reset the password"));

      toast.success(`Password reset for ${user.name || user.email}`);
      onDone?.();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reset the password");
    } finally {
      setSaving(false);
    }
  };

  return (
    <LoginModalShell
      open={open}
      onClose={onClose}
      size="md"
      icon="tabler:key"
      title="Reset password"
      subtitle={user ? `${user.name || user.email} · ${user.email}` : ""}
      onSubmit={submit}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButton}>
            Cancel
          </button>
          <button type="submit" disabled={saving} className={primaryButton}>
            {saving && <Icon icon="tabler:loader-2" width={15} className="animate-spin" />}
            Reset password
          </button>
        </>
      }
    >
      <div>
        <label htmlFor="reset-password" className={labelClass}>
          New password <span className="text-red-500">*</span>
        </label>
        <PasswordField id="reset-password" value={password} onChange={setPassword} required />
      </div>

      <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
        <input
          type="checkbox"
          checked={temporary}
          onChange={(e) => setTemporary(e.target.checked)}
          className="size-4 accent-emerald-700"
        />
        Ask them to choose their own password at next sign-in
      </label>

      <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
        <Icon icon="tabler:info-circle" width={16} className="mt-px shrink-0" />
        The old password stops working at once. Share the new one with them privately.
      </p>
    </LoginModalShell>
  );
}
