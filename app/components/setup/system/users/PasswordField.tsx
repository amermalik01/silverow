// app/components/setup/system/users/PasswordField.tsx
"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { generatePassword, inputClass } from "./loginUi";

type Props = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  /** Show the "Generate" button (for temporary passwords set by someone else). */
  canGenerate?: boolean;
  autoComplete?: string;
};

export default function PasswordField({
  id,
  value,
  onChange,
  placeholder = "At least 8 characters",
  required,
  canGenerate = true,
  autoComplete = "new-password",
}: Props) {
  const [visible, setVisible] = useState(false);

  const generate = () => {
    const next = generatePassword();
    onChange(next);
    setVisible(true);
    navigator.clipboard?.writeText(next).then(
      () => toast.success("Password generated and copied"),
      () => undefined,
    );
  };

  return (
    <div className="flex gap-2">
      <div className="relative flex-1">
        <input
          id={id}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          required={required}
          minLength={8}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`${inputClass} pr-10 font-mono`}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
        >
          <Icon icon={visible ? "tabler:eye-off" : "tabler:eye"} width={16} />
        </button>
      </div>
      {canGenerate && (
        <button
          type="button"
          onClick={generate}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          <Icon icon="tabler:wand" width={15} />
          Generate
        </button>
      )}
    </div>
  );
}
