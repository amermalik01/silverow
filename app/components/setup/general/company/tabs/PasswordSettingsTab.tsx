// app/components/setup/general/company/tabs/PasswordSettingsTab.tsx

"use client";

import React, { useState } from "react";
import { Icon } from "@iconify/react";

import {
  SectionTitle,
  cardClass,
  inputClass,
  outlineButtonClass,
  primaryButtonClass,
} from "./setupKit";

export interface PasswordSettingsData {
  expiry_time_days: number;
  reminder_start_days: number;
  grace_period_days: number;
  max_failed_attempts: number;
}

interface PasswordSettingsTabProps {
  initialData?: Partial<PasswordSettingsData>;
  onSave?: (data: PasswordSettingsData) => void;
  onCancel?: () => void;
}

const FIELDS: {
  key: keyof PasswordSettingsData;
  label: string;
  hint: string;
  unit?: string;
  icon: string;
}[] = [
  {
    key: "expiry_time_days",
    label: "Password expiry",
    hint: "Users must change their password after this many days.",
    unit: "Days",
    icon: "tabler:clock-hour-4",
  },
  {
    key: "reminder_start_days",
    label: "Expiry reminders start",
    hint: "Daily reminders begin this many days before the password expires.",
    unit: "Days",
    icon: "tabler:bell-ringing",
  },
  {
    key: "grace_period_days",
    label: "Grace period after expiry",
    hint: "Days the old password still works for the first login after expiry.",
    unit: "Days",
    icon: "tabler:hourglass",
  },
  {
    key: "max_failed_attempts",
    label: "Lock-out after failed logins",
    hint: "Consecutive failed logins before the account is locked.",
    unit: "Attempts",
    icon: "tabler:lock",
  },
];

export default function PasswordSettingsTab({
  initialData,
  onSave,
  onCancel,
}: PasswordSettingsTabProps) {
  const [isEditing, setIsEditing] = useState(false);

  const defaultValues: PasswordSettingsData = {
    expiry_time_days: initialData?.expiry_time_days ?? 999,
    reminder_start_days: initialData?.reminder_start_days ?? 999,
    grace_period_days: initialData?.grace_period_days ?? 999,
    max_failed_attempts: initialData?.max_failed_attempts ?? 999,
  };

  const [savedData, setSavedData] = useState<PasswordSettingsData>(defaultValues);
  const [formData, setFormData] = useState<PasswordSettingsData>(defaultValues);

  const handleChange = (field: keyof PasswordSettingsData, value: string) => {
    const numValue = value === "" ? 0 : parseInt(value, 10);
    setFormData((prev) => ({ ...prev, [field]: Number.isNaN(numValue) ? 0 : numValue }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedData(formData);
    setIsEditing(false);
    onSave?.(formData);
  };

  const handleCancel = () => {
    if (isEditing) {
      setFormData(savedData);
      setIsEditing(false);
    } else {
      onCancel?.();
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-slate-500 dark:text-slate-400">
          Password rules applied to every user of this company.
        </p>
        <div className="flex items-center gap-2">
          {isEditing ? (
            <>
              <button type="submit" className={primaryButtonClass}>
                <Icon icon="lucide:save" className="h-4 w-4" />
                Save Changes
              </button>
              <button type="button" onClick={handleCancel} className={outlineButtonClass}>
                Cancel
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setIsEditing(true)} className={outlineButtonClass}>
              <Icon icon="lucide:pencil" className="h-4 w-4 text-emerald-600" />
              Edit
            </button>
          )}
        </div>
      </div>

      <section className={`${cardClass} max-w-3xl`}>
        <SectionTitle
          icon="tabler:shield-lock"
          title="Password Policy"
          description="Expiry, reminders and lock-out rules."
        />

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {FIELDS.map((field) => (
            <div key={field.key} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
              <div className="flex min-w-0 items-start gap-3">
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
                  min={0}
                  value={formData[field.key]}
                  onChange={(e) => handleChange(field.key, e.target.value)}
                  disabled={!isEditing}
                  className={`${inputClass} rounded-r-none text-right tabular-nums`}
                />
                <span className="flex h-[34px] items-center rounded-r-lg border border-l-0 border-slate-300 bg-slate-50 px-2.5 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                  {field.unit}
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </form>
  );
}
