// app/components/setup/system/users/LoginModalShell.tsx
"use client";

import type { ReactNode } from "react";
import { Icon } from "@iconify/react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";

type Props = {
  open: boolean;
  onClose: () => void;
  icon: string;
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
  onSubmit: (e: React.FormEvent) => void;
  size?: "md" | "lg";
};

/** Themed modal frame (gradient header) shared by the login modals. */
export default function LoginModalShell({
  open,
  onClose,
  icon,
  title,
  subtitle,
  children,
  footer,
  onSubmit,
  size = "lg",
}: Props) {
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        className={`max-h-[92vh] gap-0 overflow-hidden [&>button]:text-white rounded-2xl border-slate-200 p-0 dark:border-slate-800 dark:bg-[#11161D] ${
          size === "lg" ? "max-w-2xl" : "max-w-md"
        }`}
      >
        <form onSubmit={onSubmit} className="flex max-h-[92vh] flex-col">
          <div className="relative bg-gradient-to-r from-[#0a3d22] via-[#0f5130] to-[#14663c] px-6 py-5 text-white">
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/20">
                <Icon icon={icon} width={21} />
              </span>
              <div className="min-w-0">
                <DialogTitle className="text-base font-semibold text-white">{title}</DialogTitle>
                <DialogDescription className="text-[13px] text-emerald-100/85">{subtitle}</DialogDescription>
              </div>
            </div>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">{children}</div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/40">
            {footer}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
