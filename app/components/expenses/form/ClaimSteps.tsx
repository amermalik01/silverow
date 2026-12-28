// app/components/expenses/form/ClaimSteps.tsx
// Where the claim has got to. Each step jumps to its part of the form.

import { Icon } from "@iconify/react";

import { KPI_TONES, KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";

export interface ClaimStep {
  label: string;
  target: string;
  done: boolean;
}

export default function ClaimSteps({ steps }: { steps: ClaimStep[] }) {
  return (
    <ol className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {steps.map((step, i) => {
        const tone = KPI_TONES[KPI_TONE_ORDER[i]];
        return (
          <li key={step.label}>
            <button
              type="button"
              onClick={() => document.getElementById(step.target)?.scrollIntoView({ behavior: "smooth", block: "start" })}
              className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold transition ${tone.card} ${tone.hover} ${tone.label}`}
            >
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${tone.icon}`}>
                {step.done ? <Icon icon="tabler:check" aria-label="Done" className="text-base" /> : i + 1}
              </span>
              {step.label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
