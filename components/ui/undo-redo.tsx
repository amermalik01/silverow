// components/ui/undo-redo.tsx
// Undo / Redo button pair for any screen using useUndoRedo().

"use client";

import { Icon } from "@iconify/react";

import { Hint } from "@/components/ui/hint";
import type { UndoRedo } from "@/lib/hooks/useUndoRedo";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";

const buttonClass =
  "flex h-full w-10 items-center justify-center text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white";

export function UndoRedoButtons({ history, className = "" }: { history: UndoRedo; className?: string }) {
  return (
    <div
      className={`inline-flex h-10 items-stretch overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-900 ${className}`}
    >
      <Hint label={history.nextUndo ? `Undo: ${history.nextUndo} (${MOD}+Z)` : "Nothing to undo"}>
        <button
          type="button"
          onClick={() => void history.undo()}
          disabled={!history.canUndo || history.busy}
          aria-label="Undo"
          className={buttonClass}
        >
          <Icon
            icon={history.busy ? "tabler:loader-2" : "tabler:arrow-back-up"}
            className={`text-lg ${history.busy ? "animate-spin" : ""}`}
          />
        </button>
      </Hint>
      <span className="w-px bg-slate-200 dark:bg-slate-700" />
      <Hint label={history.nextRedo ? `Redo: ${history.nextRedo} (${MOD}+Y)` : "Nothing to redo"}>
        <button
          type="button"
          onClick={() => void history.redo()}
          disabled={!history.canRedo || history.busy}
          aria-label="Redo"
          className={buttonClass}
        >
          <Icon icon="tabler:arrow-forward-up" className="text-lg" />
        </button>
      </Hint>
    </div>
  );
}
