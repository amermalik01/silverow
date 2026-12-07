// app/components/setup/system/roles/RoleForm.tsx
"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { RbacRole } from "@/types/rbac";

type Props = {
  open: boolean;
  role: RbacRole | null;
  onClose: () => void;
  onSaved: (role: RbacRole) => void;
};

const EXAMPLES = ["HR Manager", "Accountant", "Sales Executive", "Store Keeper"];

export default function RoleForm({ open, role, onClose, onSaved }: Props) {
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      setLoading(true);

      const res = await fetch(role ? `/api/setup/roles/${role.id}` : "/api/setup/roles", {
        method: role ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, description }),
      });
      const json: { data?: RbacRole; error?: string } = await res.json();

      if (!res.ok || !json.data) {
        throw new Error(json.error ?? "Could not save role");
      }

      toast.success(role ? "Role updated" : `Role "${json.data.name}" created`);
      onSaved(json.data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save role");
    } finally {
      setLoading(false);
    }
  };

  const inputClass =
    "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900";

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md rounded-2xl">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600">
              <Icon icon={role ? "solar:pen-2-linear" : "solar:shield-user-linear"} width={20} />
            </div>
            <DialogTitle>{role ? "Edit role" : "Create a new role"}</DialogTitle>
            <DialogDescription>
              A role is a job title, like &quot;Accountant&quot;. You choose what it can do in the next step.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-1.5">
            <label htmlFor="role-name" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Role name <span className="text-red-500">*</span>
            </label>
            <input
              id="role-name"
              autoFocus
              required
              minLength={2}
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. HR Manager"
              className={inputClass}
            />
            {!role && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {EXAMPLES.map((ex) => (
                  <button
                    key={ex}
                    type="button"
                    onClick={() => setName(ex)}
                    className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[11px] text-slate-500 transition hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 dark:border-slate-700 dark:hover:bg-emerald-950/40"
                  >
                    {ex}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="role-description" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Short description <span className="font-normal text-slate-400">(optional)</span>
            </label>
            <textarea
              id="role-description"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Who is this role for?"
              className={inputClass}
            />
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="post" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="save" size="sm" disabled={loading || name.trim().length < 2}>
              {loading ? "Saving..." : role ? "Save" : "Create role"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
