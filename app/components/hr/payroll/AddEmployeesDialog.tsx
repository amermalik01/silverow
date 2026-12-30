// app/components/hr/payroll/AddEmployeesDialog.tsx
// Adds employees who aren't yet in the payroll period (active employees first).

"use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { PayrollEmployeeOption } from "@/types/hr/payroll";

import { ErrorNote, PAYROLL_API, errorText, fetchData, inputClass } from "./payrollUi";

export default function AddEmployeesDialog({
  open,
  periodId,
  onClose,
  onAdd,
}: {
  open: boolean;
  periodId: string;
  onClose: () => void;
  onAdd: (ids: string[]) => Promise<void>;
}) {
  const [search, setSearch] = useState("");
  const [options, setOptions] = useState<PayrollEmployeeOption[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(() => {
      setLoading(true);
      fetchData<PayrollEmployeeOption[]>(`${PAYROLL_API}/employees?periodId=${periodId}&search=${encodeURIComponent(search)}`)
        .then((rows) => !cancelled && setOptions(rows))
        .catch((e) => !cancelled && setError(errorText(e, "Could not load employees.")))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [open, periodId, search]);

  const toggle = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const close = () => {
    setPicked(new Set());
    setSearch("");
    setError(null);
    onClose();
  };

  const add = async () => {
    if (!picked.size || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onAdd([...picked]);
      close();
    } catch (e) {
      setError(errorText(e, "Could not add the employees."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-lg">
        <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
          <Icon icon="tabler:user-plus" className="text-emerald-700" />
          Add employees
        </DialogTitle>
        <DialogDescription className="text-sm text-slate-500">Employees who aren&apos;t in this payroll period yet.</DialogDescription>
        <ErrorNote message={error} />
        <input className={inputClass} placeholder="Search by name or employee number" value={search} onChange={(e) => setSearch(e.target.value)} autoFocus />
        <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800">
          {loading && !options.length ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">Loading…</p>
          ) : !options.length ? (
            <p className="px-4 py-8 text-center text-sm text-slate-500">Everyone found is already in this period.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {options.map((o) => (
                <li key={o.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={picked.has(o.id)} onChange={() => toggle(o.id)} />
                    <span className="w-20 shrink-0 font-mono text-xs text-slate-500">{o.employee_code ?? "—"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900 dark:text-slate-100">{o.name}</span>
                      <span className="block truncate text-xs text-slate-500">{o.department_name ?? "No department"}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-slate-500">{picked.size ? `${picked.size} selected` : ""}</span>
          <div className="flex gap-2">
            <button type="button" onClick={close} className="inline-flex h-9 items-center rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void add()}
              disabled={!picked.size || saving}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              <Icon icon="tabler:plus" />
              Add {picked.size || ""}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
