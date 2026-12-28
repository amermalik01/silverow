// app/components/expenses/form/ClaimForm.tsx
// New expense claim, or a draft / rejected one being changed. Used by HR and by the Employee Portal.
// Saving goes: the claim and its lines, then the receipts, then (when sending) the approval request.

"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import { cardClass, fetchData, primaryButtonClass, secondaryButtonClass, sendJson } from "@/app/components/hr/leaves/leaveUi";
import { withUploadTimeout } from "@/app/components/shared/AttachmentPicker";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useUploadThing } from "@/lib/uploadthing";
import type { ExpenseCategory, ExpenseClaimDetail, ExpenseOptions, ExpenseReceipt } from "@/types/hr/expense";

import { ClaimStatusBadge } from "../ClaimBadges";
import { receiptUrl } from "../expenseUi";
import ClaimDetailsCard from "./ClaimDetailsCard";
import ClaimSteps from "./ClaimSteps";
import {
  draftProblem,
  isBlank,
  newLine,
  priceDraft,
  toDraft,
  toInput,
  type DraftClaim,
  type DraftLine,
  type NewReceipt,
} from "./claimDraft";
import ExpenseLinesCard from "./ExpenseLinesCard";
import ReceiptsCard from "./ReceiptsCard";

type Props = {
  /** "/api/hr/expenses" or "/api/me/expenses". */
  apiBase: string;
  /** The list to go back to. */
  backHref: string;
  claimId?: string;
  chooseEmployee?: boolean;
};

export default function ClaimForm(props: Props) {
  const { data: options, error: optionsError } = useSWR<ExpenseOptions, Error>(`${props.apiBase}/options`, fetchData<ExpenseOptions>);
  // Always the latest version of the claim, and never swapped underneath someone typing.
  const { data: claim, error: claimError, isValidating } = useSWR<ExpenseClaimDetail, Error>(
    props.claimId ? `${props.apiBase}/${props.claimId}` : null,
    fetchData<ExpenseClaimDetail>,
    { revalidateOnFocus: false, revalidateOnReconnect: false, revalidateIfStale: false, dedupingInterval: 0 },
  );
  const error = optionsError ?? claimError;

  if (error) return <Message text={error.message} backHref={props.backHref} />;
  if (!options || (props.claimId && (!claim || isValidating))) {
    return <div className={`${cardClass} h-96 animate-pulse`} />;
  }
  if (claim && claim.status !== "draft" && claim.status !== "rejected") {
    return <Message text={`${claim.claim_no} can't be changed any more.`} backHref={props.backHref} />;
  }
  return <Form {...props} options={options} claim={claim} />;
}

function Message({ text, backHref }: { text: string; backHref: string }) {
  return (
    <div className={`${cardClass} space-y-4 p-10 text-center text-sm text-slate-600 dark:text-slate-300`}>
      <p>{text}</p>
      <Link href={backHref} className={secondaryButtonClass}>
        Back to the list
      </Link>
    </div>
  );
}

function Form({ apiBase, backHref, chooseEmployee = false, options, claim }: Props & { options: ExpenseOptions; claim?: ExpenseClaimDetail }) {
  const router = useRouter();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<DraftClaim>(() => toDraft(claim, options));
  const [saved, setSaved] = useState<ExpenseReceipt[]>(claim?.receipts ?? []);
  const [added, setAdded] = useState<NewReceipt[]>([]);
  const [record, setRecord] = useState(claim);
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const [changed, setChanged] = useState(false);

  const uploadProblem = useRef("");
  const { startUpload } = useUploadThing("expenseReceipt", {
    onUploadError: (err) => {
      uploadProblem.current = err.message;
    },
  });

  const lines = priceDraft(draft.lines, options, saved, added);
  const filled = lines.filter((l) => !isBlank(l));
  const problem = draftProblem(draft, lines, added);
  const missing = filled.filter((l) => l.receipt === "missing");
  const busy = saving !== null;

  const change = (patch: Partial<DraftClaim>) => {
    setChanged(true);
    setDraft((d) => ({ ...d, ...patch }));
  };
  const changeLine = (id: string, patch: Partial<DraftLine>) => {
    setChanged(true);
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  };
  const addLine = (category: ExpenseCategory | undefined) =>
    change({ lines: [...draft.lines, newLine(category, draft.lines.at(-1)?.expense_date)] });

  const removeLine = (id: string) => {
    const index = draft.lines.findIndex((l) => l.id === id);
    const line = draft.lines[index];
    change({ lines: draft.lines.filter((l) => l.id !== id) });
    if (isBlank(line)) return;
    toast(`Line ${index + 1} taken off`, {
      action: { label: "Undo", onClick: () => setDraft((d) => ({ ...d, lines: d.lines.toSpliced(index, 0, line) })) },
    });
  };

  const addReceipts = (files: File[], lineId?: string) => {
    if (!files.length) return;
    setChanged(true);
    // Files dropped without a line go to the lines still missing one, in order.
    const waiting = lines.filter((l) => l.receipt === "missing").map((l) => l.id);
    setAdded((list) => [
      ...list,
      ...files.map((file, i) => ({
        key: crypto.randomUUID(),
        file,
        line_id: lineId ?? waiting[i] ?? (filled.length === 1 ? filled[0].id : ""),
      })),
    ]);
  };

  const setReceiptRemoved = async (receipt: ExpenseReceipt, removed: boolean) => {
    try {
      await sendJson(receiptUrl(receipt.id), "PUT", { removed });
      setSaved((list) => (removed ? list.filter((r) => r.id !== receipt.id) : [...list, receipt]));
      if (removed) {
        toast(`${receipt.file_name} taken off`, {
          action: { label: "Undo", onClick: () => void setReceiptRemoved(receipt, false) },
        });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the receipt");
    }
  };

  const uploadReceipts = async (claimId: string) => {
    for (const lineId of new Set(added.map((r) => r.line_id))) {
      const files = added.filter((r) => r.line_id === lineId);
      uploadProblem.current = "";
      const result = await withUploadTimeout(startUpload(files.map((r) => r.file), { claimId, lineId }));
      if (!result) throw new Error(uploadProblem.current || "The receipts could not be uploaded");
      // Off the list straight away, so trying again never uploads the same file twice.
      setAdded((list) => list.filter((r) => r.line_id !== lineId));
      setSaved((list) => [
        ...list,
        ...result.map((r) => ({ id: r.serverData.receiptId, line_id: lineId, file_name: r.name, file_size: r.size, mime_type: r.type })),
      ]);
    }
  };

  const save = async (then: "draft" | "submit") => {
    const stop = problem ?? (then === "submit" ? submitProblem() : null);
    if (stop) {
      toast.error(stop);
      return;
    }

    setSaving(then);
    let current = record;
    try {
      const input = toInput(draft, lines);
      current = record
        ? await sendJson<ExpenseClaimDetail>(`${apiBase}/${record.id}`, "PUT", input)
        : await sendJson<ExpenseClaimDetail>(apiBase, "POST", input);
      setRecord(current);

      await uploadReceipts(current.id);
      if (then === "submit") await sendJson(`${apiBase}/${current.id}/status`, "POST", { action: "submit" });

      toast.success(then === "submit" ? `${current.claim_no} sent for approval` : `${current.claim_no} saved as a draft`);
      router.push(backHref);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not save the claim";
      toast.error(current ? `${message} The claim itself is saved as a draft.` : message);
      if (current) {
        const fresh = await fetchData<ExpenseClaimDetail>(`${apiBase}/${current.id}`).catch(() => null);
        if (fresh) setSaved(fresh.receipts);
      }
      setSaving(null);
    }
  };

  const submitProblem = (): string | null => {
    if (!filled.length) return "Add at least one expense line.";
    if (missing.length) return `Attach a receipt to line ${missing.map((l) => lines.indexOf(l) + 1).join(", ")}.`;
    return null;
  };

  const leave = async () => {
    if (
      changed &&
      !(await confirm({
        title: "Leave without saving?",
        description: "What you changed on this claim will be lost.",
        confirmLabel: "Leave",
        cancelLabel: "Keep editing",
        tone: "warning",
      }))
    ) {
      return;
    }
    router.push(backHref);
  };

  const detailsDone = Boolean(draft.employee_id && draft.title.trim());
  const linesDone = filled.length > 0 && !problem;

  return (
    <div className="space-y-4">
      <div id="claim-top" className="flex scroll-mt-24 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => void leave()}
            aria-label="Back to the list"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <Icon icon="tabler:chevron-left" className="text-lg" />
          </button>
          <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 sm:flex dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            <Icon icon="tabler:receipt" className="text-[26px]" />
          </span>
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {claim ? "Change expense claim" : "New expense claim"}
              {record && (
                <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-500">
                  {record.claim_no} <ClaimStatusBadge status={record.status} />
                </span>
              )}
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Add what you spent, attach the receipts and send it for approval.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} onClick={() => void leave()} className={secondaryButtonClass}>
            Cancel
          </button>
          <button type="button" disabled={busy} onClick={() => void save("draft")} className={secondaryButtonClass}>
            <Icon icon={saving === "draft" ? "tabler:loader-2" : "tabler:device-floppy"} className={saving === "draft" ? "animate-spin" : "text-base"} />
            {saving === "draft" ? "Saving…" : record?.status === "rejected" ? "Save" : "Save draft"}
          </button>
          <button type="button" disabled={busy} onClick={() => void save("submit")} className={primaryButtonClass}>
            <Icon icon={saving === "submit" ? "tabler:loader-2" : "tabler:send"} className={saving === "submit" ? "animate-spin" : "text-base"} />
            {saving === "submit" ? "Sending…" : "Submit for approval"}
          </button>
        </div>
      </div>

      <ClaimSteps
        steps={[
          { label: "Claim details", target: "claim-details", done: detailsDone },
          { label: "Expense lines", target: "claim-lines", done: linesDone },
          { label: "Receipts", target: "claim-receipts", done: linesDone && missing.length === 0 },
          { label: "Review & submit", target: "claim-top", done: false },
        ]}
      />

      {record?.status === "rejected" && record.decision_note && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <Icon icon="tabler:message" className="mt-0.5 shrink-0 text-base" />
          <span>
            {record.decided_by_name ? `${record.decided_by_name} rejected this claim` : "This claim was rejected"}: “{record.decision_note}”
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-5">
        <div className="min-w-0 xl:col-span-3">
          <ClaimDetailsCard draft={draft} onChange={change} options={options} chooseEmployee={chooseEmployee} />
        </div>
        <div className="min-w-0 xl:col-span-2">
          <ReceiptsCard
            lines={lines}
            saved={saved}
            added={added}
            receiptOver={options.settings.receipt_over}
            currency={options.currency}
            busy={busy}
            onAdd={(files) => addReceipts(files)}
            onMatch={(key, lineId) => setAdded((list) => list.map((r) => (r.key === key ? { ...r, line_id: lineId } : r)))}
            onDrop={(key) => setAdded((list) => list.filter((r) => r.key !== key))}
            onRemoveSaved={(receipt) => void setReceiptRemoved(receipt, true)}
          />
        </div>
      </div>

      <ExpenseLinesCard
        lines={lines}
        categories={options.categories}
        currency={options.currency}
        busy={busy}
        onAdd={addLine}
        onChange={changeLine}
        onRemove={removeLine}
        onReceipts={(id, files) => addReceipts(files, id)}
      />
    </div>
  );
}
