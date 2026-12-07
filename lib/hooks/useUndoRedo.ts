// lib/hooks/useUndoRedo.ts
// Reusable undo / redo history for a screen. Each action knows how to undo and
// redo itself (usually an API call); the hook keeps the two stacks, runs one
// step at a time and wires Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z).
//
//   const history = useUndoRedo({ onError: (e) => toast.error(e.message) });
//   history.push({ label: "Marked 3 people present", undo: () => …, redo: () => … });
//   <UndoRedoButtons history={history} />

"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface UndoableAction {
  /** Short past-tense description, e.g. "Marked Amer as present". */
  label: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

export interface UndoRedo {
  push: (action: UndoableAction) => void;
  undo: () => Promise<boolean>;
  redo: () => Promise<boolean>;
  canUndo: boolean;
  canRedo: boolean;
  /** Label of what Undo / Redo would act on next. */
  nextUndo: string | null;
  nextRedo: string | null;
  busy: boolean;
}

type Options = {
  /** How many steps to remember. */
  limit?: number;
  /** Listen for Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z (ignored while typing in a field or a dialog is open). */
  shortcuts?: boolean;
  /** Called when a step fails; that step is dropped because it can no longer be applied. */
  onError?: (error: Error, action: UndoableAction, direction: "undo" | "redo") => void;
  /** Called after a step succeeds. */
  onDone?: (action: UndoableAction, direction: "undo" | "redo") => void;
};

function typingInField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

type Stacks = { past: UndoableAction[]; future: UndoableAction[] };

export function useUndoRedo({ limit = 30, shortcuts = true, onError, onDone }: Options = {}): UndoRedo {
  const [stacks, setStacks] = useState<Stacks>({ past: [], future: [] });
  const [busy, setBusy] = useState(false);

  // Mirrors for the async step, which must see the latest stacks and callbacks.
  const latest = useRef<Stacks>(stacks);
  const running = useRef(false);
  const callbacks = useRef({ onError, onDone });

  useEffect(() => {
    callbacks.current = { onError, onDone };
  }, [onError, onDone]);

  const update = useCallback((next: Stacks) => {
    latest.current = next;
    setStacks(next);
  }, []);

  const push = useCallback(
    (action: UndoableAction) => {
      update({ past: [...latest.current.past, action].slice(-limit), future: [] });
    },
    [limit, update],
  );

  const step = useCallback(
    async (direction: "undo" | "redo"): Promise<boolean> => {
      const fromKey = direction === "undo" ? "past" : "future";
      const toKey = direction === "undo" ? "future" : "past";
      const action = latest.current[fromKey][latest.current[fromKey].length - 1];

      if (!action || running.current) return false;

      running.current = true;
      setBusy(true);

      const without = (list: UndoableAction[]) => list.filter((a) => a !== action);

      try {
        await (direction === "undo" ? action.undo() : action.redo());
        const now = latest.current;
        update({ [fromKey]: without(now[fromKey]), [toKey]: [...now[toKey], action] } as Stacks);
        callbacks.current.onDone?.(action, direction);
        return true;
      } catch (err) {
        // It can no longer be applied, so it leaves the history.
        const now = latest.current;
        update({ ...now, [fromKey]: without(now[fromKey]) } as Stacks);
        callbacks.current.onError?.(err instanceof Error ? err : new Error(String(err)), action, direction);
        return false;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [update],
  );

  const undo = useCallback(() => step("undo"), [step]);
  const redo = useCallback(() => step("redo"), [step]);

  useEffect(() => {
    if (!shortcuts) return;

    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || typingInField(e.target)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;

      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        void undo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        void redo();
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcuts, undo, redo]);

  return {
    push,
    undo,
    redo,
    canUndo: stacks.past.length > 0,
    canRedo: stacks.future.length > 0,
    nextUndo: stacks.past[stacks.past.length - 1]?.label ?? null,
    nextRedo: stacks.future[stacks.future.length - 1]?.label ?? null,
    busy,
  };
}
