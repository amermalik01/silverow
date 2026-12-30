// app/components/profile/TwoFactorCard.tsx
"use client";

// "Two-factor authentication" on My Profile: turn it on with an authenticator app (QR code),
// keep the recovery codes, make new ones, or turn it off. Opens by itself when the company
// requires two-factor and it isn't set up yet.

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import PasswordField from "@/app/components/setup/system/users/PasswordField";
import { labelClass, primaryButton, readError, secondaryButton } from "@/app/components/setup/system/users/loginUi";
import { cn } from "@/lib/utils";

type Status = {
  enabled: boolean;
  enrolled_at: string | null;
  recovery_codes_left: number;
  required: boolean;
  required_from: string | null;
};

type Setup = { qr_svg: string; secret: string };

type Mode = "idle" | "setup" | "codes" | "regenerate" | "disable";

const codeInputClass =
  "h-11 w-40 rounded-lg border border-slate-300 bg-white px-3 text-center font-mono text-lg tracking-[0.35em] text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-4 focus:ring-emerald-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100";

async function post<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await readError(res, "Something went wrong"));
  const json = (await res.json()) as { data: T };
  return json.data;
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");

export default function TwoFactorCard({ email, slug }: { email: string; slug: string }) {
  const { data: session, update } = useSession();
  const searchParams = useSearchParams();
  const [status, setStatus] = useState<Status | null>(null);
  const [mode, setMode] = useState<Mode>("idle");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const mustSetUp = Boolean(session?.user?.mfa_setup_required);

  const load = useCallback(async () => {
    const res = await fetch("/api/me/mfa", { cache: "no-store" });
    if (!res.ok) return;
    const json = (await res.json()) as { data: Status };
    setStatus(json.data);
    return json.data;
  }, []);

  const begin = useCallback(async () => {
    setBusy(true);
    try {
      setSetup(await post<Setup>("/api/me/mfa/setup"));
      setCode("");
      setMode("setup");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not start the set-up");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let live = true;
    void load().then((s) => {
      if (!live || !s) return;
      if (!s.enabled && (searchParams.get("setup-2fa") || mustSetUp)) void begin();
    });
    return () => {
      live = false;
    };
    // Opened once, when the page loads
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const confirm = async () => {
    setBusy(true);
    try {
      const result = await post<{ recovery_codes: string[] }>("/api/me/mfa/confirm", { code });
      setCodes(result.recovery_codes);
      setSetup(null);
      setCode("");
      setMode("codes");
      await load();
      toast.success("Two-factor authentication is on");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That code is not right");
    } finally {
      setBusy(false);
    }
  };

  const regenerate = async () => {
    setBusy(true);
    try {
      const result = await post<{ recovery_codes: string[] }>("/api/me/mfa/recovery-codes", { code });
      setCodes(result.recovery_codes);
      setCode("");
      setMode("codes");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That code is not right");
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      await post("/api/me/mfa/disable", { password, code });
      toast.success("Two-factor authentication is off. Sign in again to continue.");
      window.location.assign("/login");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not turn it off");
      setBusy(false);
    }
  };

  const finishCodes = async () => {
    setCodes([]);
    setMode("idle");
    if (mustSetUp) {
      await update();
      window.location.assign(`/${slug}/dashboard`);
    }
  };

  const codesText = () => `Silverow recovery codes for ${email}\nEach code works once.\n\n${codes.join("\n")}\n`;
  const download = () => {
    const url = URL.createObjectURL(new Blob([codesText()], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "silverow-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const on = Boolean(status?.enabled);

  return (
    <section
      className={cn(
        "overflow-hidden rounded-2xl border bg-white shadow-2xs dark:bg-[#11161D]",
        mustSetUp && !on ? "border-amber-300 ring-4 ring-amber-500/10 dark:border-amber-800" : "border-slate-200/90 dark:border-slate-800",
      )}
    >
      {mustSetUp && !on && (
        <div className="flex items-start gap-3 bg-amber-50 px-4 py-3 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <Icon icon="tabler:shield-lock" className="mt-0.5 shrink-0 text-xl" />
          <div className="text-sm">
            <p className="font-semibold">Set up two-factor authentication</p>
            <p className="text-[13px] opacity-90">Your company requires a code from an authenticator app at sign-in. Set it up to continue.</p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 p-4">
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl",
            on ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-slate-800",
          )}
        >
          <Icon icon={on ? "tabler:shield-check" : "tabler:shield"} width={20} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Two-factor authentication</p>
          <p className="text-xs text-slate-500">
            {!status
              ? "Loading…"
              : on
                ? `On since ${fmt(status.enrolled_at)} · ${status.recovery_codes_left} recovery code${status.recovery_codes_left === 1 ? "" : "s"} left`
                : status.required
                  ? status.required_from
                    ? `Required by your company from ${fmt(status.required_from)}`
                    : "Required by your company"
                  : "Off: sign-in needs only your password"}
          </p>
        </div>
        {status && mode === "idle" && (
          <div className="flex flex-wrap gap-2">
            {!on && (
              <button type="button" onClick={() => void begin()} disabled={busy} className={primaryButton}>
                <Icon icon="tabler:shield-plus" width={16} />
                Turn on
              </button>
            )}
            {on && (
              <>
                <button type="button" onClick={() => (setCode(""), setMode("regenerate"))} className={secondaryButton}>
                  <Icon icon="tabler:refresh" width={16} />
                  New recovery codes
                </button>
                {!status.required && (
                  <button type="button" onClick={() => (setCode(""), setPassword(""), setMode("disable"))} className={secondaryButton}>
                    <Icon icon="tabler:shield-off" width={16} />
                    Turn off
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {mode === "setup" && setup && (
        <div className="grid gap-5 border-t border-slate-100 p-4 md:grid-cols-[200px_1fr] dark:border-slate-800">
          {/* The QR code is drawn on the server (qrcode package) from the otpauth address */}
          <div
            className="mx-auto w-[200px] rounded-xl border border-slate-200 bg-white p-2 [&>svg]:h-auto [&>svg]:w-full"
            dangerouslySetInnerHTML={{ __html: setup.qr_svg }}
          />
          <div className="space-y-3 text-sm text-slate-700 dark:text-slate-300">
            <ol className="list-decimal space-y-1 pl-5">
              <li>Open an authenticator app on your phone (Google or Microsoft Authenticator, 1Password, Authy…).</li>
              <li>Add an account and scan the QR code. Can&apos;t scan? Type this key:</li>
            </ol>
            <p className="select-all rounded-lg bg-slate-50 px-3 py-2 font-mono text-[13px] tracking-wider text-slate-900 dark:bg-slate-800 dark:text-slate-100">
              {setup.secret}
            </p>
            <div>
              <label htmlFor="mfa-setup-code" className={labelClass}>
                3. Enter the 6-digit code the app shows
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="mfa-setup-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  className={codeInputClass}
                  placeholder="000000"
                />
                <button type="button" onClick={() => void confirm()} disabled={busy || code.length !== 6} className={primaryButton}>
                  {busy ? "Checking…" : "Turn on"}
                </button>
                {!mustSetUp && (
                  <button type="button" onClick={() => (setSetup(null), setMode("idle"))} className={secondaryButton} disabled={busy}>
                    Cancel
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {mode === "codes" && codes.length > 0 && (
        <div className="space-y-3 border-t border-slate-100 p-4 dark:border-slate-800">
          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
            <Icon icon="tabler:alert-triangle" className="mt-0.5 shrink-0" />
            Save these recovery codes somewhere safe. Each one signs you in once if you lose your phone. They are shown only now.
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {codes.map((c) => (
              <code key={c} className="rounded-lg bg-slate-50 px-2 py-1.5 text-center font-mono text-sm text-slate-900 dark:bg-slate-800 dark:text-slate-100">
                {c}
              </code>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(codesText()).then(() => toast.success("Copied"))}
              className={secondaryButton}
            >
              <Icon icon="tabler:copy" width={16} />
              Copy
            </button>
            <button type="button" onClick={download} className={secondaryButton}>
              <Icon icon="tabler:download" width={16} />
              Download
            </button>
            <button type="button" onClick={() => void finishCodes()} className={primaryButton}>
              I&apos;ve saved them
            </button>
          </div>
        </div>
      )}

      {(mode === "regenerate" || mode === "disable") && (
        <div className="space-y-3 border-t border-slate-100 p-4 dark:border-slate-800">
          <p className="text-sm text-slate-700 dark:text-slate-300">
            {mode === "regenerate"
              ? "Enter a code from your authenticator app. Your old recovery codes stop working."
              : "Enter your password and a code from your authenticator app (or a recovery code). You will be signed out."}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            {mode === "disable" && (
              <div className="w-64">
                <label htmlFor="mfa-disable-password" className={labelClass}>
                  Password
                </label>
                <PasswordField id="mfa-disable-password" value={password} onChange={setPassword} canGenerate={false} autoComplete="current-password" required />
              </div>
            )}
            <div>
              <label htmlFor="mfa-step-code" className={labelClass}>
                Code
              </label>
              <input
                id="mfa-step-code"
                inputMode={mode === "regenerate" ? "numeric" : "text"}
                autoComplete="one-time-code"
                maxLength={mode === "regenerate" ? 6 : 11}
                value={code}
                onChange={(e) => setCode(mode === "regenerate" ? e.target.value.replace(/\D/g, "") : e.target.value)}
                className={codeInputClass}
                placeholder={mode === "regenerate" ? "000000" : "Code"}
              />
            </div>
            <button
              type="button"
              onClick={() => void (mode === "regenerate" ? regenerate() : disable())}
              disabled={busy || code.length < 6 || (mode === "disable" && !password)}
              className={primaryButton}
            >
              {busy ? "…" : mode === "regenerate" ? "Make new codes" : "Turn off"}
            </button>
            <button type="button" onClick={() => setMode("idle")} className={secondaryButton} disabled={busy}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
