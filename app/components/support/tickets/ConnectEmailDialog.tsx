// app/components/support/tickets/ConnectEmailDialog.tsx

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

import { inputClass, labelClass, primaryButtonClass, secondaryButtonClass } from "./ticketUi";

type Provider = "microsoft" | "google" | "imap";

const PROVIDERS: { key: Provider; name: string; detail: string; icon: string }[] = [
  { key: "microsoft", name: "Microsoft 365 / Outlook", detail: "Sign in with Microsoft", icon: "logos:microsoft-icon" },
  { key: "google", name: "Google Workspace / Gmail", detail: "Sign in with Google", icon: "logos:google-gmail" },
  { key: "imap", name: "Other mailbox (IMAP)", detail: "Server, username and password", icon: "tabler:server-2" },
];

/**
 * Connect a support mailbox so incoming emails become tickets.
 * Screen only for now: how the connection works is still to be decided, so nothing is saved.
 */
export default function ConnectEmailDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [provider, setProvider] = useState<Provider>("microsoft");
  const [mailbox, setMailbox] = useState("");

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg gap-0 p-0">
        <div className="border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40">
              <Icon icon="solar:letter-linear" className="text-xl" />
            </span>
            Connect Email
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-slate-500">
            Connect your support mailbox and each new email will open a ticket automatically, with replies kept on
            the ticket.
          </DialogDescription>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div>
            <span className={labelClass}>Email provider</span>
            <div className="space-y-2" role="radiogroup" aria-label="Email provider">
              {PROVIDERS.map((p) => {
                const active = provider === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setProvider(p.key)}
                    className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition ${
                      active
                        ? "border-emerald-600 bg-emerald-50/60 ring-1 ring-emerald-600 dark:bg-emerald-950/30"
                        : "border-slate-200 hover:border-slate-300 dark:border-slate-700"
                    }`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                      <Icon icon={p.icon} className="text-xl text-slate-600" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{p.name}</span>
                      <span className="block text-xs text-slate-500">{p.detail}</span>
                    </span>
                    <Icon
                      icon={active ? "tabler:circle-check-filled" : "tabler:circle"}
                      className={`text-xl ${active ? "text-emerald-700" : "text-slate-300"}`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block">
            <span className={labelClass}>Support mailbox</span>
            <input
              type="email"
              value={mailbox}
              onChange={(e) => setMailbox(e.target.value)}
              placeholder="support@yourcompany.com"
              className={inputClass}
            />
          </label>

          <div className="flex gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            <Icon icon="tabler:info-circle" className="mt-px shrink-0 text-base" />
            Connecting a mailbox is coming soon. Nothing is saved yet.
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4 dark:border-slate-800">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>
            Close
          </button>
          <button type="button" disabled className={primaryButtonClass} title="Coming soon">
            <Icon icon="tabler:link" className="text-base" />
            Connect
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
