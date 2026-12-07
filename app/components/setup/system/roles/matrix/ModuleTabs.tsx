// app/components/setup/system/roles/matrix/ModuleTabs.tsx
"use client";

import { Icon } from "@iconify/react";

import { cn } from "@/lib/utils";

import { MODULE_ICONS } from "./constants";
import { countSelected, type TreeNode } from "./tree";

type Props = {
  tree: TreeNode[];
  activeName: string | null;
  subGroups: TreeNode[];
  activeSubName: string | null;
  selected: Set<string>;
  onSelect: (name: string) => void;
  onSelectSub: (name: string) => void;
};

export default function ModuleTabs({
  tree,
  activeName,
  subGroups,
  activeSubName,
  selected,
  onSelect,
  onSelectSub,
}: Props) {
  return (
    <>
      <div className="mt-4 flex flex-wrap gap-2 px-5">
        {tree.map((root) => {
          const granted = countSelected(root.allIds, selected);
          const active = root.name === activeName;

          return (
            <button
              key={root.name}
              type="button"
              onClick={() => onSelect(root.name)}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-medium transition-all",
                active
                  ? "border-emerald-600 bg-emerald-600 text-white shadow-sm"
                  : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:text-emerald-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300",
              )}
            >
              <Icon
                icon={MODULE_ICONS[root.name] ?? "solar:folder-linear"}
                width={17}
              />
              {root.label}
              <span
                className={cn(
                  "rounded-full px-1.5 text-[11px] font-semibold",
                  active
                    ? "bg-white/20 text-white"
                    : granted
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300"
                      : "bg-slate-100 text-slate-400 dark:bg-slate-800",
                )}
              >
                {granted}
              </span>
            </button>
          );
        })}
      </div>

      {subGroups.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1 px-5">
          {subGroups.map((g) => {
            const active = g.name === activeSubName;
            const granted = countSelected(g.allIds, selected);

            return (
              <button
                key={g.name}
                type="button"
                onClick={() => onSelectSub(g.name)}
                className={cn(
                  "rounded-lg px-3.5 py-2 text-sm font-semibold transition",
                  active
                    ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-800"
                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800",
                )}
              >
                {g.label}
                {granted > 0 && (
                  <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 text-[10px] text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
                    {granted}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
