// app/components/portal/profile/ProfileCompletionCard.tsx
// How much of my profile is filled in, with a way to jump to what is missing.

import { Icon } from "@iconify/react";

import type { ProfileCompletion, ProfileTab } from "./profileFields";

export default function ProfileCompletionCard({
  completion: { percent, missing },
  onOpen,
}: {
  completion: ProfileCompletion;
  onOpen: (tab: ProfileTab, mine: boolean) => void;
}) {
  return (
    <section className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
      <div className="flex items-center gap-3">
        <Icon
          icon={missing.length === 0 ? "tabler:circle-check" : "tabler:progress-check"}
          className="shrink-0 text-3xl text-emerald-700 dark:text-emerald-400"
        />
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-slate-900 dark:text-slate-100">Profile Completion</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">Your profile is {percent}% complete.</p>
        </div>
        <span className="text-lg font-bold tabular-nums text-emerald-800 dark:text-emerald-300">{percent}%</span>
      </div>
      <div
        role="progressbar"
        aria-label="Profile completion"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-3 h-2 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-900/50"
      >
        <div className="h-full rounded-full bg-emerald-700 dark:bg-emerald-500" style={{ width: `${percent}%` }} />
      </div>
      {missing.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-slate-600 dark:text-slate-300">Still missing:</span>
          {missing.map((m) => (
            <button
              key={m.label}
              type="button"
              onClick={() => onOpen(m.tab, m.mine)}
              className="rounded-full border border-emerald-300 bg-white px-2.5 py-1 font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
            >
              {m.label}
              {!m.mine && " (ask HR)"}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
