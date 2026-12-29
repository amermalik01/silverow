// app/components/finance/bank-feed/EntryApproval.tsx
//
// Receipts, payments and journals proposed from bank lines: the entry card (what will be posted),
// approve / reject / withdraw with a confirmation, and the Approvals page.

"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { FeedEntry } from "@/types/finance/bank-feed";

import {
  AccountFilter,
  BANK_FEED_API,
  ENTRY_KIND,
  EntryStatusChip,
  ErrorNote,
  ModuleHeading,
  SignedAmount,
  TableTabs,
  cardClass,
  errorText,
  fetchData,
  inputClass,
  money,
  outlineButton,
  sendJson,
  shortDate,
  solidButton,
  useFeedAccounts,
} from "./bankFeedUi";

/** The double entry the journal will post, in words. */
export function postingLines(e: Pick<FeedEntry, "kind" | "party_name" | "gl_account_label" | "amount">, moneyIn: boolean, bankName: string) {
  const amount = e.amount;
  if (e.kind === "receipt") {
    return [
      { side: "Debit", what: `${bankName} (bank)`, amount },
      { side: "Credit", what: `${e.party_name ?? "Customer"} (customer ledger)`, amount },
    ];
  }
  if (e.kind === "payment") {
    return [
      { side: "Debit", what: `${e.party_name ?? "Supplier"} (supplier ledger)`, amount },
      { side: "Credit", what: `${bankName} (bank)`, amount },
    ];
  }
  return moneyIn
    ? [
        { side: "Debit", what: `${bankName} (bank)`, amount },
        { side: "Credit", what: e.gl_account_label ?? "G/L account", amount },
      ]
    : [
        { side: "Debit", what: e.gl_account_label ?? "G/L account", amount },
        { side: "Credit", what: `${bankName} (bank)`, amount },
      ];
}

export function PostingPreview({ rows, currency }: { rows: { side: string; what: string; amount: number }[]; currency: string }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((r) => (
          <tr key={r.side + r.what} className="border-b border-dashed border-slate-100 last:border-0 dark:border-slate-800">
            <td className="w-16 py-1.5 text-xs font-semibold uppercase text-slate-500">{r.side}</td>
            <td className="py-1.5 text-slate-800 dark:text-slate-200">{r.what}</td>
            <td className="py-1.5 text-right font-medium tabular-nums text-slate-900 dark:text-slate-100">{money(r.amount, currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function RejectDialog({ entry, own, onClose, onDone }: { entry: FeedEntry; own: boolean; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const submit = async () => {
    setSaving(true);
    setError("");
    try {
      await sendJson(`${BANK_FEED_API}/entries/${entry.id}/reject`, "POST", { reason: reason || null });
      toast.success(own ? "Entry withdrawn: the bank line is back to match" : "Entry rejected: the bank line is back to match");
      onDone();
    } catch (err) {
      setError(errorText(err, "Could not reject the entry"));
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-md">
        <DialogTitle className="text-lg font-bold text-slate-900 dark:text-slate-100">{own ? "Withdraw this entry?" : "Reject this entry?"}</DialogTitle>
        <DialogDescription className="text-sm text-slate-500">
          Nothing is posted. The bank line goes back to the lines to match, so it can be matched or a new entry proposed.
        </DialogDescription>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          maxLength={300}
          placeholder={own ? "Why (optional)" : "Why: the person who proposed it sees this (optional)"}
          className={`${inputClass} h-auto py-2`}
        />
        <ErrorNote message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className={outlineButton}>
            Cancel
          </button>
          <button type="button" onClick={() => void submit()} disabled={saving} className={`${solidButton} bg-rose-700 hover:bg-rose-800`}>
            {saving ? "…" : own ? "Withdraw" : "Reject"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The entry with its posting preview and, while it waits, the approve / reject buttons. */
export function EntryCard({
  entry,
  bankName,
  currency,
  moneyIn,
  canPost,
  userId,
  isAdmin,
  onChanged,
  showLine = false,
}: {
  entry: FeedEntry;
  bankName: string;
  currency: string;
  moneyIn: boolean;
  canPost: boolean;
  userId: string;
  isAdmin: boolean;
  onChanged: () => void;
  showLine?: boolean;
}) {
  const { slug } = useParams<{ slug: string }>();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const own = entry.created_by === userId;
  const kind = ENTRY_KIND[entry.kind];
  const rows = postingLines(entry, moneyIn, bankName);

  const approve = async () => {
    const ok = await confirm({
      title: `Approve and post this ${kind.label.toLowerCase()}?`,
      description: (
        <div className="space-y-2">
          <p>
            A {kind.source} is created and posted on {shortDate(entry.posting_date)}, then matched to the bank line. This can only be undone by
            reversing the journal.
          </p>
          <PostingPreview rows={rows} currency={currency} />
        </div>
      ),
      confirmLabel: "Approve and post",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await sendJson(`${BANK_FEED_API}/entries/${entry.id}/approve`, "POST");
      toast.success(`${kind.label} posted and matched`);
      onChanged();
    } catch (err) {
      toast.error(errorText(err, "Could not approve the entry"));
      onChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40">
          <Icon icon={kind.icon} className="text-lg" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {kind.label} · {entry.party_name ?? entry.gl_account_label}
          </p>
          <p className="text-xs text-slate-500">
            {kind.source} · {shortDate(entry.posting_date)} · proposed by {entry.created_by_name ?? "—"} on {shortDate(entry.created_at.slice(0, 10))}
          </p>
        </div>
        <span className="ml-auto">
          <EntryStatusChip status={entry.status} />
        </span>
      </div>
      {showLine && (
        <Link
          href={`/${slug}/finance/bank-feed/transactions/${entry.line_id}`}
          className="mb-3 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs hover:bg-slate-100 dark:bg-slate-800/60"
        >
          <Icon icon="tabler:building-bank" className="text-emerald-700" />
          <span className="text-slate-600 dark:text-slate-300">
            {entry.account_name} · {shortDate(entry.txn_date)} · {entry.line_description}
          </span>
          <SignedAmount amount={entry.line_amount ?? 0} currency={currency} className="ml-auto" />
        </Link>
      )}
      <p className="mb-2 text-sm text-slate-700 dark:text-slate-300">
        {entry.description}
        {entry.reference && <span className="ml-2 font-mono text-xs text-slate-500">{entry.reference}</span>}
      </p>
      <PostingPreview rows={rows} currency={currency} />
      {entry.status === "approved" && entry.journal_no && (
        <p className="mt-2 text-xs text-emerald-700">
          Posted as journal {entry.journal_no} · approved by {entry.decided_by_name ?? "—"} on {shortDate(entry.decided_at?.slice(0, 10))}
        </p>
      )}
      {entry.status === "rejected" && (
        <p className="mt-2 text-xs text-rose-700">
          Rejected by {entry.decided_by_name ?? "—"} on {shortDate(entry.decided_at?.slice(0, 10))}
          {entry.reject_reason ? `: ${entry.reject_reason}` : ""}
        </p>
      )}
      {entry.status === "pending" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          {entry.journal_id && <span className="text-xs text-amber-700">A draft journal was made by an earlier approval that could not post.</span>}
          {canPost && (!own || isAdmin) && (
            <button type="button" onClick={() => void approve()} disabled={busy} className={solidButton}>
              <Icon icon="tabler:circle-check" />
              {busy ? "Posting…" : "Approve and post"}
            </button>
          )}
          {canPost && own && !isAdmin && <span className="text-xs text-slate-500">Someone else must approve an entry you proposed.</span>}
          {(canPost || own) && (
            <button type="button" onClick={() => setRejecting(true)} disabled={busy} className={outlineButton}>
              <Icon icon="tabler:x" className="text-rose-600" />
              {own && !canPost ? "Withdraw" : "Reject"}
            </button>
          )}
        </div>
      )}
      {rejecting && (
        <RejectDialog
          entry={entry}
          own={own && !canPost}
          onClose={() => setRejecting(false)}
          onDone={() => {
            setRejecting(false);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ approvals page */

type EntryList = { rows: FeedEntry[]; can_post: boolean; user_id: string; is_admin: boolean };

const TABS = [
  { key: "pending", label: "Waiting for approval" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
] as const;
type Tab = (typeof TABS)[number]["key"];

export function ApprovalsPage() {
  const { slug } = useParams<{ slug: string }>();
  const { accounts } = useFeedAccounts();
  const [accountId, setAccountId] = useState("");
  const [tab, setTab] = useState<Tab>("pending");
  const { data, error, mutate } = useSWR<EntryList, Error>(
    `${BANK_FEED_API}/entries?status=${tab}${accountId ? `&account_id=${accountId}` : ""}`,
    fetchData<EntryList>,
  );
  const accountOf = (name?: string) => accounts.find((a) => a.name === name);

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Finance" }, { label: "Bank Feed", href: `/${slug}/finance/bank-feed` }, { label: "Approvals" }]} />
      <ModuleHeading
        icon="tabler:checklist"
        title="Approvals"
        subtitle="Receipts, payments and journals proposed from bank lines. Each is posted only when someone approves it."
        actions={<AccountFilter accounts={accounts} value={accountId} onChange={setAccountId} />}
      />
      <ErrorNote message={error?.message} />
      <section className={`${cardClass} min-w-0`}>
        <TableTabs tabs={TABS.map((t) => ({ ...t, count: t.key === "pending" && tab === "pending" ? data?.rows.length : undefined }))} active={tab} onChange={setTab} />
        <div className="p-4">
          {!data ? (
            <div className="h-40 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
          ) : !data.rows.length ? (
            <div className="flex flex-col items-center gap-2 py-12 text-center">
              <Icon icon="tabler:circle-check" className="text-4xl text-emerald-600" />
              <p className="text-sm text-slate-500">{tab === "pending" ? "Nothing is waiting for approval." : "Nothing here yet."}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
              {data.rows.map((e) => (
                <EntryCard
                  key={e.id}
                  entry={e}
                  bankName={e.account_name ?? "Bank"}
                  currency={e.currency ?? accountOf(e.account_name)?.currency ?? "GBP"}
                  moneyIn={(e.line_amount ?? 0) > 0}
                  canPost={data.can_post}
                  userId={data.user_id}
                  isAdmin={data.is_admin}
                  onChanged={() => void mutate()}
                  showLine
                />
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
