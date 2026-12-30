// app/components/setup/general/company/tabs/PasswordSettingsTab.tsx
//
// Setup › Company › Password Settings: the password rules of this company, applied at sign-in
// (lock-out, expiry, grace period) and whenever a password is set (length, characters), and who
// must use two-factor authentication.

"use client";

import React, { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { SectionTitle, cardClass, inputClass, outlineButtonClass, primaryButtonClass } from "./setupKit";

export interface PasswordSettingsData {
  min_length: number;
  require_uppercase: boolean;
  require_lowercase: boolean;
  require_number: boolean;
  require_symbol: boolean;
  expiry_time_days: number;
  reminder_start_days: number;
  grace_period_days: number;
  max_failed_attempts: number;
  lockout_minutes: number;
  require_mfa: "off" | "admins" | "all";
  mfa_grace_until: string | null;
}

type NumberKey = "min_length" | "expiry_time_days" | "reminder_start_days" | "grace_period_days" | "max_failed_attempts" | "lockout_minutes";
type SwitchKey = "require_uppercase" | "require_lowercase" | "require_number" | "require_symbol";

const DEFAULTS: PasswordSettingsData = {
  min_length: 8,
  require_uppercase: false,
  require_lowercase: false,
  require_number: false,
  require_symbol: false,
  expiry_time_days: 0,
  reminder_start_days: 14,
  grace_period_days: 3,
  max_failed_attempts: 5,
  lockout_minutes: 15,
  require_mfa: "off",
  mfa_grace_until: null,
};

const API = "/api/setup/general/password-settings";

const NUMBER_FIELDS: { key: NumberKey; label: string; hint: string; unit: string; icon: string; max: number; min?: number }[] = [
  { key: "min_length", label: "Minimum length", hint: "Shortest password allowed.", unit: "Characters", icon: "tabler:ruler-2", min: 6, max: 64 },
  { key: "expiry_time_days", label: "Password expiry", hint: "Users must change their password after this many days. 0 = never.", unit: "Days", icon: "tabler:clock-hour-4", max: 3650 },
  { key: "reminder_start_days", label: "Expiry reminders start", hint: "A daily reminder starts this many days before the password expires.", unit: "Days", icon: "tabler:bell-ringing", max: 365 },
  { key: "grace_period_days", label: "Grace period after expiry", hint: "Days the expired password still signs in, only to change it. Afterwards an admin must reset it.", unit: "Days", icon: "tabler:hourglass", max: 90 },
  { key: "max_failed_attempts", label: "Lock-out after failed logins", hint: "Wrong passwords in a row before the account is locked. 0 = never lock.", unit: "Attempts", icon: "tabler:lock", max: 50 },
  { key: "lockout_minutes", label: "Lock-out time", hint: "How long a locked account stays locked. 0 = until an admin resets the password.", unit: "Minutes", icon: "tabler:lock-clock", max: 10080 },
];

const SWITCHES: { key: SwitchKey; label: string; example: string }[] = [
  { key: "require_uppercase", label: "A capital letter", example: "A–Z" },
  { key: "require_lowercase", label: "A small letter", example: "a–z" },
  { key: "require_number", label: "A number", example: "0–9" },
  { key: "require_symbol", label: "A symbol", example: "! @ # $ …" },
];

export default function PasswordSettingsTab() {
  const [isEditing, setIsEditing] = useState(false);
  const [saved, setSaved] = useState<PasswordSettingsData>(DEFAULTS);
  const [form, setForm] = useState<PasswordSettingsData>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(API, { cache: "no-store" })
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as { data?: PasswordSettingsData; error?: string };
        if (!res.ok || !json.data) throw new Error(json.error || "Could not load the password settings");
        if (live) {
          setSaved(json.data);
          setForm(json.data);
        }
      })
      .catch((err) => live && toast.error(err instanceof Error ? err.message : "Could not load the password settings"))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);

  const setNumber = (key: NumberKey, value: string) => {
    const n = value === "" ? 0 : parseInt(value, 10);
    setForm((prev) => ({ ...prev, [key]: Number.isNaN(n) ? 0 : n }));
  };

  const save = async () => {
    if (!isEditing || saving) return;
    setSaving(true);
    try {
      const res = await fetch(API, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
      const json = (await res.json().catch(() => ({}))) as { data?: PasswordSettingsData; error?: string };
      if (!res.ok || !json.data) throw new Error(json.error || "Could not save the password settings");
      setSaved(json.data);
      setForm(json.data);
      setIsEditing(false);
      toast.success("Password settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the password settings");
    } finally {
      setSaving(false);
    }
  };

  const disabled = !isEditing || saving;

  return (
    // Saving only from the Save button (or Enter while editing). The Edit and Save buttons are
    // separate elements (keys): otherwise React reuses the Edit button, turns it into a submit
    // button during the click, and the form saves straight away.
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (isEditing) void save();
      }}
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-slate-500 dark:text-slate-400">
          Password rules for every user of this company: checked when a password is set and at every sign-in.
        </p>
        <div className="flex items-center gap-2">
          {isEditing ? (
            <>
              <button key="save" type="button" onClick={() => void save()} className={primaryButtonClass} disabled={saving}>
                <Icon icon="lucide:save" className="h-4 w-4" />
                {saving ? "Saving…" : "Save Changes"}
              </button>
              <button key="cancel" type="button" onClick={() => (setForm(saved), setIsEditing(false))} className={outlineButtonClass} disabled={saving}>
                Cancel
              </button>
            </>
          ) : (
            <button key="edit" type="button" onClick={() => setIsEditing(true)} className={outlineButtonClass} disabled={loading}>
              <Icon icon="lucide:pencil" className="h-4 w-4 text-emerald-600" />
              Edit
            </button>
          )}
        </div>
      </div>

      <div className="grid max-w-5xl grid-cols-1 gap-4 xl:grid-cols-2">
        <section className={cardClass}>
          <SectionTitle icon="tabler:shield-lock" title="Password Policy" description="Expiry, reminders and lock-out rules." />
          {loading ? (
            <div className="h-48 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {NUMBER_FIELDS.map((field) => (
                <div key={field.key} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                      <Icon icon={field.icon} className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-black dark:text-slate-200">{field.label}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">{field.hint}</p>
                    </div>
                  </div>
                  <div className="flex w-44 items-center">
                    <input
                      type="number"
                      min={field.min ?? 0}
                      max={field.max}
                      value={form[field.key]}
                      onChange={(e) => setNumber(field.key, e.target.value)}
                      disabled={disabled}
                      className={`${inputClass} rounded-r-none text-right tabular-nums`}
                    />
                    <span className="flex h-[34px] items-center rounded-r-lg border border-l-0 border-slate-300 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                      {field.unit}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={cardClass}>
          <SectionTitle icon="tabler:forms" title="Password Must Contain" description="Checked for new logins, password resets and own password changes." />
          {loading ? (
            <div className="h-48 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : (
            <div className="space-y-2">
              {SWITCHES.map((s) => (
                <label
                  key={s.key}
                  className={`flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-800 ${disabled ? "opacity-80" : "cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60"}`}
                >
                  <span>
                    <span className="block text-sm font-medium text-black dark:text-slate-200">{s.label}</span>
                    <span className="text-[11px] text-slate-500">{s.example}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={form[s.key]}
                    disabled={disabled}
                    onChange={(e) => setForm((prev) => ({ ...prev, [s.key]: e.target.checked }))}
                    className="h-4 w-4 accent-emerald-700"
                  />
                </label>
              ))}
              <p className="pt-2 text-[11px] text-slate-500 dark:text-slate-400">
                A password may not contain the user&apos;s email name. Resetting a user&apos;s password in Setup › Users also unlocks the account and signs
                them out everywhere.
              </p>
            </div>
          )}
        </section>

        <section className={`${cardClass} xl:col-span-2`}>
          <SectionTitle
            icon="tabler:shield-check"
            title="Two-Factor Authentication"
            description="A code from an authenticator app at every sign-in, on top of the password."
          />
          {loading ? (
            <div className="h-20 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-2">
                <p className="text-sm font-medium text-black dark:text-slate-200">Required for</p>
                {[
                  { value: "off", label: "No one", hint: "Anyone may turn it on from My Profile." },
                  { value: "admins", label: "Company admins", hint: "Admins must set it up; others may." },
                  { value: "all", label: "Everyone", hint: "Every login of the company must set it up." },
                ].map((o) => (
                  <label
                    key={o.value}
                    className={`flex items-start gap-3 rounded-lg border px-3 py-2 dark:border-slate-800 ${form.require_mfa === o.value ? "border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/20" : "border-slate-200"} ${disabled ? "" : "cursor-pointer"}`}
                  >
                    <input
                      type="radio"
                      name="require_mfa"
                      value={o.value}
                      checked={form.require_mfa === o.value}
                      disabled={disabled}
                      onChange={() => setForm((prev) => ({ ...prev, require_mfa: o.value as PasswordSettingsData["require_mfa"] }))}
                      className="mt-1 accent-emerald-700"
                    />
                    <span>
                      <span className="block text-sm font-medium text-black dark:text-slate-200">{o.label}</span>
                      <span className="text-[11px] text-slate-500">{o.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="space-y-2">
                <p className="text-sm font-medium text-black dark:text-slate-200">Set up by</p>
                <input
                  type="date"
                  value={form.mfa_grace_until ?? ""}
                  onChange={(e) => setForm((prev) => ({ ...prev, mfa_grace_until: e.target.value || null }))}
                  disabled={disabled || form.require_mfa === "off"}
                  className={`${inputClass} max-w-[220px]`}
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Until this date people can still sign in without it. Empty = from their next sign-in. After it, only My Profile opens until
                  two-factor is set up. An admin can turn it off for someone who lost their phone in Setup › Users.
                </p>
              </div>
            </div>
          )}
        </section>
      </div>
    </form>
  );
}
