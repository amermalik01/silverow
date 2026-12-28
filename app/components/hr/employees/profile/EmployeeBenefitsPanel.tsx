// app/components/hr/employees/profile/EmployeeBenefitsPanel.tsx
//
// Benefits tab: the employee's assigned benefits (mobile, car, insurance, allowances…) with
// what the company and the employee pay, plus notes about their benefits.
// Removing a benefit waits a few seconds so it can be undone.

"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@iconify/react";
import { formatDistanceToNow, parseISO } from "date-fns";
import useSWR from "swr";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type {
  BenefitType,
  EmployeeBenefit,
  EmployeeBenefitInput,
  EmployeeBenefitNote,
} from "@/types/hr/employee-profile";

import { primaryButtonClass, secondaryButtonClass } from "../../leaves/leaveUi";
import BenefitDialog from "./BenefitDialog";
import { BENEFIT_TYPES, benefitDetailLines, benefitInfo, benefitName, formatContribution } from "./benefitTypes";
import { getProfileData, sendProfileData } from "./profileApi";
import { ProfileCard, StatusChip, cardClass, formatDate, inputClass } from "./profileUi";

const UNDO_MS = 6000;

/** "+ Add Benefit ˅" — pick the kind of benefit to add. */
export function AddBenefitMenu({ onPick }: { onPick: (type: BenefitType) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={primaryButtonClass}>
          <Icon icon="tabler:plus" className="text-lg" />
          Add Benefit
          <Icon icon="tabler:chevron-down" className="ml-1 border-l border-white/30 pl-1.5 text-xl" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {BENEFIT_TYPES.map((b) => (
          <DropdownMenuItem key={b.type} onSelect={() => onPick(b.type)} className="cursor-pointer gap-2.5 py-2">
            <Icon icon={b.icon} className="text-lg text-emerald-700 dark:text-emerald-400" />
            {b.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

type Props = {
  /** Empty while adding a new employee: benefits are then kept here and sent with Create Employee. */
  employeeId: string;
  employeeName: string;
  currency: string;
  canEdit: boolean;
  /** Benefits of an employee not saved yet. */
  draftBenefits?: EmployeeBenefitInput[];
  onDraftChange?: (benefits: EmployeeBenefitInput[]) => void;
};

/** A not-yet-saved benefit shown as a row; its id is its position. */
const draftRow = (b: EmployeeBenefitInput, index: number, currency: string): EmployeeBenefit => ({
  ...b,
  id: `draft-${index}`,
  currency,
  created_at: "",
  updated_at: "",
});

const draftIndex = (id: string) => Number(id.replace("draft-", ""));

export default function EmployeeBenefitsPanel({
  employeeId,
  employeeName,
  currency,
  canEdit,
  draftBenefits = [],
  onDraftChange,
}: Props) {
  const isDraft = !employeeId;
  const base = `/api/hr/employees/${encodeURIComponent(employeeId)}`;
  const {
    data: saved,
    error,
    isLoading,
    mutate,
  } = useSWR<EmployeeBenefit[]>(isDraft ? null : `${base}/benefits`, getProfileData, { revalidateOnFocus: false });

  const [addType, setAddType] = useState<BenefitType | null>(null);
  const [editing, setEditing] = useState<EmployeeBenefit | null>(null);
  const [hidden, setHidden] = useState<string[]>([]);
  const pending = useRef(new Map<string, number>());

  /* Leaving the page doesn't cancel a removal that wasn't undone */
  useEffect(() => {
    const timers = pending.current;
    return () => {
      for (const [benefitId, timer] of timers) {
        window.clearTimeout(timer);
        void sendProfileData(`${base}/benefits/${benefitId}`, "DELETE").catch(() => undefined);
      }
      timers.clear();
    };
  }, [base]);

  const closeDialog = () => {
    setEditing(null);
    setAddType(null);
  };

  const save = async (input: EmployeeBenefitInput) => {
    const name = benefitName(input);

    if (isDraft) {
      const next = editing
        ? draftBenefits.map((b, i) => (i === draftIndex(editing.id) ? input : b))
        : [...draftBenefits, input];
      onDraftChange?.(next);
      toast.success(editing ? `${name} updated.` : `${name} added. It will be saved with the employee.`);
    } else if (editing) {
      const result = await sendProfileData<EmployeeBenefit>(`${base}/benefits/${editing.id}`, "PUT", input);
      await mutate((list) => (list ?? []).map((b) => (b.id === result.id ? result : b)), { revalidate: false });
      toast.success(`${name} updated.`);
    } else {
      const result = await sendProfileData<EmployeeBenefit>(`${base}/benefits`, "POST", input);
      await mutate((list) => [...(list ?? []), result], { revalidate: false });
      toast.success(`${name} added.`);
    }
    closeDialog();
  };

  const removeDraft = (benefit: EmployeeBenefit) => {
    const before = draftBenefits;
    onDraftChange?.(before.filter((_, i) => i !== draftIndex(benefit.id)));
    toast(`${benefitName(benefit)} removed`, {
      duration: UNDO_MS,
      action: { label: "Undo", onClick: () => onDraftChange?.(before) },
    });
  };

  const remove = (benefit: EmployeeBenefit) => {
    if (isDraft) return removeDraft(benefit);

    setHidden((ids) => [...ids, benefit.id]);

    const timer = window.setTimeout(async () => {
      pending.current.delete(benefit.id);
      try {
        await sendProfileData(`${base}/benefits/${benefit.id}`, "DELETE");
        await mutate((list) => (list ?? []).filter((b) => b.id !== benefit.id), { revalidate: false });
      } catch (err) {
        toast.error(err instanceof Error ? `${benefitName(benefit)} wasn't removed: ${err.message}` : "Not removed.");
      } finally {
        setHidden((ids) => ids.filter((id) => id !== benefit.id));
      }
    }, UNDO_MS);
    pending.current.set(benefit.id, timer);

    toast(`${benefitName(benefit)} removed`, {
      duration: UNDO_MS,
      action: {
        label: "Undo",
        onClick: () => {
          window.clearTimeout(pending.current.get(benefit.id));
          pending.current.delete(benefit.id);
          setHidden((ids) => ids.filter((id) => id !== benefit.id));
        },
      },
    });
  };

  const benefits = isDraft ? draftBenefits.map((b, i) => draftRow(b, i, currency)) : saved;
  const rows = (benefits ?? []).filter((b) => !hidden.includes(b.id));
  const dialogOpen = Boolean(editing) || Boolean(addType);

  return (
    <div className="space-y-4">
      <ProfileCard
        title="Assigned Benefits"
        icon="tabler:gift"
        className="!p-0 overflow-hidden [&>div:first-child]:px-4 [&>div:first-child]:pt-4 sm:[&>div:first-child]:px-5 sm:[&>div:first-child]:pt-5"
        actions={canEdit ? <AddBenefitMenu onPick={setAddType} /> : undefined}
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-[13px] font-semibold text-slate-700 dark:bg-slate-900 dark:text-slate-300 [&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-3">
                <th className="w-10 !pl-5">#</th>
                <th>Benefit Type</th>
                <th>Details</th>
                <th>Company Contribution</th>
                <th>Employee Contribution</th>
                <th>Start Date</th>
                <th>End Date</th>
                <th>Status</th>
                {canEdit && <th className="!pr-5 text-center">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {isLoading &&
                [0, 1, 2].map((i) => (
                  <tr key={i}>
                    <td colSpan={canEdit ? 9 : 8} className="px-5 py-3">
                      <div className="h-8 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))}

              {!isLoading && (error || rows.length === 0) && (
                <tr>
                  <td colSpan={canEdit ? 9 : 8} className="px-5 py-10 text-center">
                    <Icon
                      icon={error ? "tabler:cloud-off" : "tabler:gift-off"}
                      className="mx-auto mb-2 text-4xl text-slate-300"
                    />
                    <p className="font-medium text-slate-700 dark:text-slate-300">
                      {error ? "Benefits couldn't be loaded" : "No benefits assigned yet"}
                    </p>
                    <p className="mt-0.5 text-sm text-slate-500">
                      {error
                        ? error.message
                        : canEdit
                          ? "Use Add Benefit to give this employee a mobile, car, insurance or allowance."
                          : "Benefits given to this employee will show here."}
                    </p>
                    {error && (
                      <button type="button" onClick={() => void mutate()} className={`${secondaryButtonClass} mt-3`}>
                        <Icon icon="tabler:refresh" />
                        Try again
                      </button>
                    )}
                  </td>
                </tr>
              )}

              {!isLoading &&
                !error &&
                rows.map((b, index) => {
                  const info = benefitInfo(b.benefit_type);
                  const lines = benefitDetailLines(b);
                  return (
                    <tr
                      key={b.id}
                      className="text-slate-800 hover:bg-slate-50/70 dark:text-slate-200 dark:hover:bg-slate-900/60 [&>td]:px-3 [&>td]:py-2.5"
                    >
                      <td className="!pl-5 tabular-nums text-slate-500">{index + 1}</td>
                      <td>
                        <span className="flex items-center gap-2.5 whitespace-nowrap font-medium">
                          <Icon icon={info.icon} className="shrink-0 text-xl text-emerald-700 dark:text-emerald-400" />
                          {benefitName(b)}
                        </span>
                      </td>
                      <td className="max-w-[260px] text-[13px] leading-snug">
                        {lines.length ? lines.map((line) => <div key={line}>{line}</div>) : "–"}
                      </td>
                      <td className="whitespace-nowrap tabular-nums">
                        {formatContribution(b.company_contribution, b.company_period, b.currency || currency)}
                      </td>
                      <td className="whitespace-nowrap tabular-nums">
                        {formatContribution(b.employee_contribution, b.employee_period, b.currency || currency)}
                      </td>
                      <td className="whitespace-nowrap tabular-nums">{formatDate(b.start_date)}</td>
                      <td className="whitespace-nowrap tabular-nums">{formatDate(b.end_date)}</td>
                      <td>
                        <StatusChip status={b.status} />
                      </td>
                      {canEdit && (
                        <td className="!pr-5">
                          <div className="flex justify-center gap-1.5">
                            <button
                              type="button"
                              title="Edit"
                              aria-label={`Edit ${benefitName(b)}`}
                              onClick={() => setEditing(b)}
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:border-emerald-400 hover:text-emerald-700 dark:border-slate-700 dark:text-slate-300"
                            >
                              <Icon icon="tabler:edit" className="text-base" />
                            </button>
                            <button
                              type="button"
                              title="Remove"
                              aria-label={`Remove ${benefitName(b)}`}
                              onClick={() => remove(b)}
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-rose-100 bg-rose-50 text-rose-600 hover:border-rose-300 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-400"
                            >
                              <Icon icon="tabler:trash" className="text-base" />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </ProfileCard>

      {/* {isDraft ? (
        <p className="px-1 text-sm text-slate-500">Notes about benefits can be added once the employee is created.</p>
      ) : (
        <BenefitNotes base={base} canEdit={canEdit} />
      )} */}

      {dialogOpen && (
        <BenefitDialog
          key={editing?.id ?? addType ?? "new"}
          benefit={editing}
          initialType={addType ?? "mobile"}
          employeeName={employeeName}
          onClose={closeDialog}
          onSave={save}
        />
      )}
    </div>
  );
}

function BenefitNotes({ base, canEdit }: { base: string; canEdit: boolean }) {
  const { data: notes, error, mutate } = useSWR<EmployeeBenefitNote[]>(`${base}/benefit-notes`, getProfileData, {
    revalidateOnFocus: false,
  });
  const [body, setBody] = useState("");
  const [saving, setSaving] = useState(false);

  const add = async () => {
    const text = body.trim();
    if (!text || saving) return;
    setSaving(true);
    try {
      const note = await sendProfileData<EmployeeBenefitNote>(`${base}/benefit-notes`, "POST", { body: text });
      await mutate((list) => [note, ...(list ?? [])], { revalidate: false });
      setBody("");
      toast.success("Note added.");
    } catch (err) {
      toast.error(err instanceof Error ? `The note wasn't saved: ${err.message}` : "The note wasn't saved.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={`${cardClass} p-4 sm:p-5`}>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-slate-100">
        <Icon icon="tabler:message-2" className="text-2xl text-emerald-700 dark:text-emerald-400" />
        Notes
      </h2>

      {canEdit && (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void add();
            }}
            rows={2}
            maxLength={1000}
            placeholder="Add a note about employee benefits..."
            className={`${inputClass} h-auto min-h-[64px] flex-1 resize-y py-2.5`}
          />
          <button
            type="button"
            onClick={() => void add()}
            disabled={!body.trim() || saving}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-emerald-700 bg-white px-5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-emerald-600 dark:bg-transparent dark:text-emerald-300 dark:hover:bg-emerald-950/40"
          >
            {saving && <Icon icon="tabler:loader-2" className="animate-spin" />}
            Add Note
          </button>
        </div>
      )}

      {notes && notes.length > 0 && (
        <ul className="mt-4 space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
              <p className="whitespace-pre-line text-sm text-slate-800 dark:text-slate-200">{n.body}</p>
              <p className="mt-1 text-xs text-slate-500">
                {n.author_name} · {formatDistanceToNow(parseISO(n.created_at), { addSuffix: true })}
              </p>
            </li>
          ))}
        </ul>
      )}
      {!canEdit && notes?.length === 0 && <p className="text-sm text-slate-500">No notes yet.</p>}
      {error && !canEdit && <p className="text-sm text-slate-500">Notes could not be loaded.</p>}
    </section>
  );
}
