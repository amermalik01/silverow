// components/ui/confirm-dialog.tsx
// App-wide replacement for the browser's confirm(). Mounted once in app/providers.tsx.
//
//   const confirm = useConfirm();
//   if (!(await confirm({ title: "Discard changes?", confirmLabel: "Discard", tone: "danger" }))) return;

"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Icon } from "@iconify/react";

export type ConfirmTone = "default" | "danger" | "warning";

export interface ConfirmOptions {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  /** Iconify icon name; defaults by tone. */
  icon?: string;
}

type Ask = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Ask | null>(null);

const TONES: Record<ConfirmTone, { icon: string; badge: string; button: string }> = {
  default: {
    icon: "tabler:help-circle",
    badge: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
    button: "bg-emerald-800 hover:bg-emerald-900 focus-visible:ring-emerald-600 dark:bg-emerald-600 dark:hover:bg-emerald-500",
  },
  warning: {
    icon: "tabler:alert-triangle",
    badge: "bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-300",
    button: "bg-amber-600 hover:bg-amber-700 focus-visible:ring-amber-500",
  },
  danger: {
    icon: "tabler:alert-octagon",
    badge: "bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300",
    button: "bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-500",
  },
};

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((answer: boolean) => void) | null>(null);

  const ask = useCallback<Ask>((next) => {
    // A second ask while one is open answers the first with "no".
    resolver.current?.(false);
    setOptions(next);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const answer = (value: boolean) => {
    resolver.current?.(value);
    resolver.current = null;
    setOptions(null);
  };

  const tone = TONES[options?.tone ?? "default"];

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <DialogPrimitive.Root open={options !== null} onOpenChange={(open) => !open && answer(false)}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[9998] bg-slate-950/50 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content role="alertdialog" className="fixed left-1/2 top-1/2 z-[9999] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-slate-200 bg-white p-6 shadow-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 dark:border-slate-800 dark:bg-[#11161D]">
            {options && (
              <>
                <div className="flex gap-4">
                  <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${tone.badge}`}>
                    <Icon icon={options.icon ?? tone.icon} className="text-2xl" />
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <DialogPrimitive.Title className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {options.title}
                    </DialogPrimitive.Title>
                    {options.description ? (
                      <DialogPrimitive.Description className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                        {options.description}
                      </DialogPrimitive.Description>
                    ) : (
                      <DialogPrimitive.Description className="sr-only">{options.title}</DialogPrimitive.Description>
                    )}
                  </div>
                </div>
                <div className="mt-6 flex justify-end gap-2">
                  <button
                    type="button"
                    autoFocus
                    onClick={() => answer(false)}
                    className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                    {options.cancelLabel ?? "Cancel"}
                  </button>
                  <button
                    type="button"
                    onClick={() => answer(true)}
                    className={`inline-flex h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold text-white shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${tone.button}`}
                  >
                    {options.confirmLabel ?? "Confirm"}
                  </button>
                </div>
              </>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </ConfirmContext.Provider>
  );
}

/** Ask a yes/no question in the app's own dialog. Resolves true when confirmed. */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  if (!ask) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return ask;
}
