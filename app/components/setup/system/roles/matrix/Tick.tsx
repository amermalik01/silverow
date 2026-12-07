// app/components/setup/system/roles/matrix/Tick.tsx
"use client";

import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check, Minus } from "lucide-react";

import { cn } from "@/lib/utils";

import type { TickState } from "./tree";

type Props = {
  state: TickState;
  onChange: () => void;
  label: string;
  disabled?: boolean;
};

export default function Tick({
  state,
  onChange,
  label,
  disabled = false,
}: Props) {
  return (
    <CheckboxPrimitive.Root
      checked={state}
      onCheckedChange={onChange}
      aria-label={label}
      disabled={disabled}
      className={cn(
        "disabled:cursor-not-allowed disabled:opacity-70",
        "inline-flex size-5 shrink-0 items-center justify-center rounded-md border transition-all duration-150 outline-none",
        "border-slate-300 bg-white hover:border-emerald-500 focus-visible:ring-2 focus-visible:ring-emerald-500/40",
        "dark:border-slate-600 dark:bg-slate-900",
        "data-[state=checked]:border-emerald-600 data-[state=checked]:bg-emerald-600 data-[state=checked]:text-white",
        "data-[state=indeterminate]:border-emerald-600 data-[state=indeterminate]:bg-emerald-50 data-[state=indeterminate]:text-emerald-700",
        "dark:data-[state=indeterminate]:bg-emerald-900/40 dark:data-[state=indeterminate]:text-emerald-300",
      )}
    >
      <CheckboxPrimitive.Indicator>
        {state === "indeterminate" ? (
          <Minus className="size-3" strokeWidth={3} />
        ) : (
          <Check className="size-3.5" strokeWidth={3} />
        )}
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}
