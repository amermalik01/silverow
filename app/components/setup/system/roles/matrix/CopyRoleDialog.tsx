// app/components/setup/system/roles/matrix/CopyRoleDialog.tsx
"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { RbacRole } from "@/types/rbac";

type Props = {
  open: boolean;
  targetName: string;
  roles: RbacRole[];
  onClose: () => void;
  onCopied: (permissionIds: string[], source: RbacRole) => void;
};

export default function CopyRoleDialog({
  open,
  targetName,
  roles,
  onClose,
  onCopied,
}: Props) {
  const [copyingId, setCopyingId] = useState<string | null>(null);

  const copyFrom = async (source: RbacRole) => {
    try {
      setCopyingId(source.id);

      const res = await fetch(`/api/setup/roles/${source.id}/permissions`);
      const json: { permission_ids?: string[]; error?: string } =
        await res.json();

      if (!res.ok) throw new Error(json.error ?? "Could not copy");

      onCopied(json.permission_ids ?? [], source);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not copy");
    } finally {
      setCopyingId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md rounded-2xl">
        <DialogHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600">
            <Icon icon="solar:copy-linear" width={20} />
          </div>
          <DialogTitle>Copy ticks from another role</DialogTitle>
          <DialogDescription>
            Pick a role. Its ticks will replace the ticks of {targetName}.
            Nothing is saved until you press Save.
          </DialogDescription>
        </DialogHeader>
        <div className="max-h-[50vh] space-y-1.5 overflow-y-auto">
          {roles.map((r) => (
            <button
              key={r.id}
              type="button"
              disabled={copyingId !== null}
              onClick={() => copyFrom(r)}
              className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-3 text-left transition hover:border-emerald-300 hover:bg-emerald-50/60 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-emerald-950/30"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-slate-800 dark:text-slate-200">
                  {r.name}
                </span>
                <span className="text-[11px] text-slate-500">
                  {r.permission_count} ticked
                </span>
              </span>
              <span className="shrink-0 text-xs font-medium text-emerald-700">
                {copyingId === r.id ? "Copying…" : "Use this"}
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
