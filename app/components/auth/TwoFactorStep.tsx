// app/components/auth/TwoFactorStep.tsx
"use client";

// Second step of the sign-in for a login with two-factor authentication: the 6-digit code from
// the authenticator app, or one of the recovery codes.

import { useState, type FormEvent } from "react";
import { signIn } from "next-auth/react";
import { Icon } from "@iconify/react";

import { Button } from "@/components/ui/button";

const MESSAGES: Record<string, string> = {
  MFA_INVALID: "That code is not right. Use the newest code from your app.",
  MFA_EXPIRED: "This sign-in timed out. Enter your email and password again.",
  ACCOUNT_LOCKED: "This account is locked after too many failed attempts. Try again later or ask your administrator.",
};

export default function TwoFactorStep({
  ticket,
  onBack,
  onSignedIn,
}: {
  ticket: string;
  onBack: (message?: string) => void;
  onSignedIn: () => void;
}) {
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await signIn("credentials", { ticket, code: code.trim(), redirect: false });
    if (res?.ok) {
      onSignedIn();
      return;
    }
    const reason = res?.error ?? "";
    if (reason === "MFA_EXPIRED" || reason === "ACCOUNT_LOCKED") {
      onBack(MESSAGES[reason]);
      return;
    }
    setError(MESSAGES[reason] ?? MESSAGES.MFA_INVALID);
    setCode("");
    setLoading(false);
  };

  return (
    <form onSubmit={submit} className="mt-6 space-y-4">
      <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
        <Icon icon="tabler:shield-lock" className="mt-0.5 shrink-0 text-xl" />
        <p>
          {recovery
            ? "Enter one of your recovery codes. Each code works once."
            : "Open your authenticator app and enter the 6-digit code for Silverow."}
        </p>
      </div>

      {error && <div className="rounded-md border border-red-200 bg-red-50 p-3 text-center text-sm text-red-600">{error}</div>}

      <input
        autoFocus
        inputMode={recovery ? "text" : "numeric"}
        autoComplete="one-time-code"
        maxLength={recovery ? 11 : 6}
        value={code}
        onChange={(e) => setCode(recovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ""))}
        placeholder={recovery ? "XXXXX-XXXXX" : "000000"}
        aria-label={recovery ? "Recovery code" : "Authentication code"}
        className="h-14 w-full rounded-md border border-slate-200 bg-slate-50/80 text-center font-mono text-2xl tracking-[0.4em] focus:border-emerald-600 focus:bg-white focus:outline-none focus:ring-4 focus:ring-emerald-100"
      />

      <Button
        type="submit"
        disabled={loading || (recovery ? code.replace(/[^A-Z0-9]/g, "").length < 10 : code.length !== 6)}
        className="h-12 w-full rounded-md bg-emerald-700 text-[16px] font-semibold text-white shadow-md shadow-emerald-900/20 hover:bg-emerald-800"
      >
        {loading ? "Checking…" : "Verify and sign in"}
      </Button>

      <div className="flex items-center justify-between text-sm">
        <button type="button" onClick={() => onBack()} className="text-slate-500 hover:text-slate-800">
          ← Back
        </button>
        <button
          type="button"
          onClick={() => (setRecovery((v) => !v), setCode(""), setError(""))}
          className="font-medium text-emerald-700 hover:underline"
        >
          {recovery ? "Use the authenticator app" : "Use a recovery code"}
        </button>
      </div>
    </form>
  );
}
