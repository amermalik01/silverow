// app/components/setup/system/roles/matrix/FullAccessBar.tsx
"use client";

import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";

import Tick from "./Tick";
import { countSelected, tickState } from "./tree";

type Props = {
  allIds: string[];
  selected: Set<string>;
  onToggle: (ids: string[]) => void;
  readOnly: boolean;
};

export default function FullAccessBar({
  allIds,
  selected,
  onToggle,
  readOnly,
}: Props) {
  const state = tickState(allIds, selected);
  const count = countSelected(allIds, selected);

  return (
    <div
      className={cn(
        "mx-5 mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 transition-colors",
        state === true
          ? "border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/30"
          : "border-slate-200 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-950/30",
      )}
    >
      <label
        className={cn("flex items-center gap-3", !readOnly && "cursor-pointer")}
      >
        <Tick
          state={state}
          onChange={() => onToggle(allIds)}
          label="Full access to everything"
          disabled={readOnly}
        />
        <span>
          <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-white">
            <Icon
              icon="solar:crown-linear"
              width={16}
              className="text-amber-500"
            />
            Full access
          </span>
          <span className="block text-[13px] text-slate-500 dark:text-slate-400">
            Tick everything in every area and report. Use it for roles like
            Director or CEO.
          </span>
        </span>
      </label>
      <span className="text-[13px] text-slate-500 dark:text-slate-400">
        <b className="font-semibold text-slate-800 dark:text-slate-200">
          {count}
        </b>{" "}
        of {allIds.length} ticked
      </span>
    </div>
  );
}
