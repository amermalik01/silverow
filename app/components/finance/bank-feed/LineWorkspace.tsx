// app/components/finance/bank-feed/LineWorkspace.tsx
//
// One bank line: match it to ledger entries already posted on the bank's G/L account (one or
// several), propose a receipt / payment / journal for it (posted only after approval), or
// ignore it. Matched lines show their entries and can be unmatched until reconciled.

"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Icon } from "@iconify/react";
import { toast } from "sonner";
import useSWR from "swr";

import AccountPicker from "@/app/components/hr/payroll/AccountPicker";
import { EmployeeFormLook } from "@/app/components/hr/employees/profile/profileUi";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import SupplierLookupModal from "@/app/components/purchases/purchase-orders/SupplierLookupModal";
import CustomerLookupModal from "@/app/components/shared/modals/CustomerLookupModal";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { usePermissions } from "@/lib/hooks/usePermissions";
import type { Candidate, EntryKind, LineDetail } from "@/types/finance/bank-feed";
import type { PayrollAccountRef } from "@/types/hr/payroll";

import { EntryCard, PostingPreview, postingLines } from "./EntryApproval";
import {
  BANK_FEED_API,
  ENTRY_KIND,
  ErrorNote,
  LineStatusChip,
  RecordHeader,
  RecordTabs,
  Section,
  SignedAmount,
  errorText,
  fetchData,
  fieldRowClass,
  inputClass,
  labelClass,
  money,
  outlineButton,
  sendJson,
  shortDate,
  solidButton,
} from "./bankFeedUi";

type Tab = "match" | "create" | "ignore";

const splitLabel = (label: string, id: string): PayrollAccountRef => {
  const [code, ...rest] = label.split(" - ");
  return { id, code, name: rest.join(" - ") };
};

/* ------------------------------------------------------------------ match */

function MatchPanel({ detail, onDone, canEdit }: { detail: LineDetail; onDone: () => void; canEdit: boolean }) {
  const { line } = detail;
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { data: found } = useSWR<LineDetail, Error>(
    query ? `${BANK_FEED_API}/lines/${line.id}?search=${encodeURIComponent(query)}` : null,
    fetchData<LineDetail>,
  );
  const candidates: Candidate[] = useMemo(() => (query ? (found?.candidates ?? []) : detail.candidates), [query, found, detail.candidates]);
  const [known, setKnown] = useState<Map<string, Candidate>>(new Map());
  useEffect(() => {
    setKnown((prev) => {
      const next = new Map(prev);
      for (const c of candidates) next.set(c.id, c);
      return next;
    });
  }, [candidates]);

  const total = Math.round([...picked].reduce((s, id) => s + (known.get(id)?.amount ?? 0), 0) * 100) / 100;
  const difference = Math.round((line.amount - total) * 100) / 100;
  const fits = picked.size > 0 && Math.abs(difference) <= detail.amount_tolerance + 0.0001;

  // One exact, close match: pick it for the user
  useEffect(() => {
    if (query || picked.size) return;
    const exact = detail.candidates.filter((c) => c.exact && c.date_gap <= detail.match_date_window);
    if (exact.length === 1) setPicked(new Set([exact[0].id]));
  }, [detail.candidates, detail.match_date_window, query, picked.size]);

  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const match = async () => {
    setSaving(true);
    setError("");
    try {
      await sendJson(`${BANK_FEED_API}/lines/${line.id}/match`, "POST", { gl_entry_ids: [...picked] });
      toast.success(picked.size > 1 ? `Matched to ${picked.size} ledger entries` : "Matched");
      onDone();
    } catch (err) {
      setError(errorText(err, "Could not match the line"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="flex min-w-[260px] flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
          }}
        >
          <div className="relative flex-1">
            <Icon icon="tabler:search" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Find any open ledger entry: document no, name, description or amount"
              className={`${inputClass} pl-8`}
            />
          </div>
          <button type="submit" className={outlineButton}>
            Find
          </button>
          {query && (
            <button type="button" className={outlineButton} onClick={() => (setQuery(""), setSearch(""))}>
              Suggestions
            </button>
          )}
        </form>
      </div>
      <p className="text-xs text-slate-500">
        {query
          ? `Open ${line.amount > 0 ? "money-in" : "money-out"} ledger entries on this bank account that match “${query}”.`
          : `Open ${line.amount > 0 ? "money-in" : "money-out"} ledger entries on this bank account within ${detail.match_date_window * 2} days, best first. Tick several when one bank line pays more than one entry.`}
      </p>

      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            <tr>
              <th className="w-10 px-3 py-2" />
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Document</th>
              <th className="px-3 py-2">Description</th>
              <th className="px-3 py-2">Party</th>
              <th className="px-3 py-2 text-right">Amount</th>
              <th className="px-3 py-2">Fit</th>
            </tr>
          </thead>
          <tbody>
            {query && !found ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                  Searching…
                </td>
              </tr>
            ) : !candidates.length ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-500">
                  No open ledger entries found. Search wider, or create an entry for this line.
                </td>
              </tr>
            ) : (
              candidates.map((c) => {
                const on = picked.has(c.id);
                return (
                  <tr
                    key={c.id}
                    onClick={() => canEdit && toggle(c.id)}
                    className={`cursor-pointer border-t border-slate-100 dark:border-slate-800 ${on ? "bg-emerald-50/70 dark:bg-emerald-950/30" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"}`}
                  >
                    <td className="px-3 py-2">
                      <input type="checkbox" checked={on} readOnly disabled={!canEdit} className="h-4 w-4 accent-emerald-700" aria-label="Pick" />
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums">{shortDate(c.posting_date)}</td>
                    <td className="px-3 py-2 font-mono text-xs">{c.document_no ?? "—"}</td>
                    <td className="max-w-[280px] truncate px-3 py-2" title={c.description ?? ""}>
                      {c.description ?? "—"}
                    </td>
                    <td className="px-3 py-2">{c.party_name || "—"}</td>
                    <td className="px-3 py-2 text-right">
                      <SignedAmount amount={c.amount} currency={line.currency} />
                    </td>
                    <td className="px-3 py-2">
                      {c.exact ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                          Same amount{c.date_gap ? ` · ${c.date_gap}d` : " · same day"}
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-500">{c.date_gap}d apart</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 dark:bg-slate-800/60">
        <div className="flex flex-wrap gap-5 text-sm">
          <span>
            Bank line <SignedAmount amount={line.amount} currency={line.currency} />
          </span>
          <span>
            Picked ({picked.size}) <SignedAmount amount={total} currency={line.currency} />
          </span>
          <span className={Math.abs(difference) < 0.005 ? "text-emerald-700" : "text-amber-700"}>
            Difference <b className="tabular-nums">{money(difference, line.currency)}</b>
          </span>
        </div>
        {canEdit && (
          <button type="button" onClick={() => void match()} disabled={!fits || saving} className={solidButton}>
            <Icon icon="tabler:link" />
            {saving ? "Matching…" : "Match"}
          </button>
        )}
      </div>
      <ErrorNote message={error} />
    </div>
  );
}

/* ------------------------------------------------------------------ create entry */

function CreatePanel({ detail, onDone, canCreate }: { detail: LineDetail; onDone: () => void; canCreate: boolean }) {
  const { line } = detail;
  const confirm = useConfirm();
  const moneyIn = line.amount > 0;
  const [kind, setKind] = useState<EntryKind>(moneyIn ? "receipt" : "payment");
  const [party, setParty] = useState<{ id: string; name: string; code?: string } | null>(null);
  const [account, setAccount] = useState<PayrollAccountRef | null>(
    detail.suspense_account ? splitLabel(detail.suspense_account.label, detail.suspense_account.id) : null,
  );
  const [postingDate, setPostingDate] = useState(line.txn_date);
  const [description, setDescription] = useState(line.description.slice(0, 250));
  const [reference, setReference] = useState(line.reference ?? "");
  const [lookup, setLookup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const amount = Math.abs(line.amount);

  const kinds: { id: EntryKind; hint: string; disabled: boolean }[] = [
    { id: "receipt", hint: "Money from a customer", disabled: !moneyIn },
    { id: "payment", hint: "Money to a supplier", disabled: moneyIn },
    { id: "journal", hint: "Bank charges, interest, transfers…", disabled: false },
  ];

  const propose = async () => {
    setError("");
    if (kind !== "journal" && !party) return setError(kind === "receipt" ? "Choose the customer." : "Choose the supplier.");
    if (kind === "journal" && !account) return setError("Choose the G/L account.");
    if (!description.trim()) return setError("Enter a description.");
    const preview = postingLines(
      { kind, party_name: party?.name ?? null, gl_account_label: account ? `${account.code} - ${account.name}` : null, amount },
      moneyIn,
      line.account_name,
    );
    const ok = await confirm({
      title: `Propose this ${ENTRY_KIND[kind].label.toLowerCase()} for approval?`,
      description: (
        <div className="space-y-2">
          <p>
            Nothing is posted yet. Once someone with Bank Feed approval rights approves it, a {ENTRY_KIND[kind].source} is posted on {shortDate(postingDate)}{" "}
            and matched to this bank line:
          </p>
          <PostingPreview rows={preview} currency={line.currency} />
        </div>
      ),
      confirmLabel: "Send for approval",
    });
    if (!ok) return;
    setSaving(true);
    try {
      await sendJson(`${BANK_FEED_API}/lines/${line.id}/entries`, "POST", {
        kind,
        party_id: kind === "journal" ? null : party?.id,
        party_name: kind === "journal" ? null : party?.name,
        gl_account_id: kind === "journal" ? account?.id : null,
        posting_date: postingDate,
        description: description.trim(),
        reference: reference.trim() || null,
      });
      toast.success("Sent for approval");
      onDone();
    } catch (err) {
      setError(errorText(err, "Could not propose the entry"));
    } finally {
      setSaving(false);
    }
  };

  if (!canCreate) return <p className="py-8 text-center text-sm text-slate-500">You can&apos;t create bank feed entries.</p>;

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Section title="New Entry" icon="tabler:file-plus" description="Proposed now, posted after approval.">
        <div className="mb-2 grid grid-cols-3 gap-2">
          {kinds.map((k) => (
            <button
              key={k.id}
              type="button"
              disabled={k.disabled}
              onClick={() => (setKind(k.id), setParty(null))}
              className={`rounded-xl border px-3 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                kind === k.id
                  ? "border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600 dark:bg-emerald-950/40"
                  : "border-slate-200 hover:border-emerald-300 dark:border-slate-700"
              }`}
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <Icon icon={ENTRY_KIND[k.id].icon} className="text-emerald-700" />
                {ENTRY_KIND[k.id].label}
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-500">{k.hint}</span>
            </button>
          ))}
        </div>
        {kind !== "journal" ? (
          <div className={fieldRowClass}>
            <label className={labelClass}>
              {kind === "receipt" ? "Customer" : "Supplier"}
              <span className="ml-1 text-red-500">*</span>
            </label>
            <button
              type="button"
              onClick={() => setLookup(true)}
              className={`${inputClass} flex items-center gap-2 text-left sm:col-span-2 ${party ? "" : "text-slate-400"}`}
            >
              <Icon icon={kind === "receipt" ? "tabler:user-dollar" : "tabler:truck"} className="shrink-0 text-base text-emerald-600" />
              <span className="truncate">{party ? `${party.code ? `${party.code} · ` : ""}${party.name}` : `Choose a ${kind === "receipt" ? "customer" : "supplier"}`}</span>
            </button>
          </div>
        ) : (
          <AccountPicker label="G/L Account" value={account} onChange={setAccount} required hint="The other side of the bank, e.g. bank charges" />
        )}
        <div className={fieldRowClass}>
          <label className={labelClass}>Posting Date</label>
          <input type="date" value={postingDate} onChange={(e) => setPostingDate(e.target.value)} className={`${inputClass} sm:col-span-2`} />
        </div>
        <div className={fieldRowClass}>
          <label className={labelClass}>
            Description<span className="ml-1 text-red-500">*</span>
          </label>
          <input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={250} className={`${inputClass} sm:col-span-2`} />
        </div>
        <div className={fieldRowClass}>
          <label className={labelClass}>Reference</label>
          <input value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} className={`${inputClass} sm:col-span-2`} />
        </div>
        <div className={fieldRowClass}>
          <label className={labelClass}>Amount</label>
          <div className="sm:col-span-2">
            <SignedAmount amount={line.amount} currency={line.currency} />
            <span className="ml-2 text-xs text-slate-500">the bank line&apos;s amount</span>
          </div>
        </div>
        <ErrorNote message={error} />
        <div className="flex justify-end pt-2">
          <button type="button" onClick={() => void propose()} disabled={saving} className={solidButton}>
            <Icon icon="tabler:send" />
            {saving ? "Sending…" : "Send for approval"}
          </button>
        </div>
      </Section>
      <Section title="What Will Be Posted" icon="tabler:book" description={`${ENTRY_KIND[kind].source}, after approval`}>
        <PostingPreview
          rows={postingLines(
            { kind, party_name: party?.name ?? null, gl_account_label: account ? `${account.code} - ${account.name}` : null, amount },
            moneyIn,
            line.account_name,
          )}
          currency={line.currency}
        />
        <p className="mt-3 text-xs text-slate-500">
          {kind === "receipt"
            ? "The receipt is left open on the customer's account: allocate it to their invoices from the customer ledger."
            : kind === "payment"
              ? "The payment is left open on the supplier's account: allocate it to their invoices from the supplier ledger."
              : "Use for bank charges, interest, card fees or transfers between your own accounts."}
        </p>
      </Section>
      {lookup && kind === "receipt" && (
        <CustomerLookupModal
          open
          onClose={() => setLookup(false)}
          onSelect={(c) => {
            setParty({ id: c.id, name: c.name, code: c.customer_code });
            setLookup(false);
          }}
        />
      )}
      {lookup && kind === "payment" && (
        <SupplierLookupModal
          open
          onClose={() => setLookup(false)}
          onSelect={(s) => {
            setParty({ id: s.id, name: s.name, code: s.supplier_code });
            setLookup(false);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ ignore */

function IgnorePanel({ detail, onDone, canEdit }: { detail: LineDetail; onDone: () => void; canEdit: boolean }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const reasons = ["Duplicate on the statement", "Transfer already recorded", "Not a company transaction", "Reversed by the bank"];
  const ignore = async () => {
    if (!reason.trim()) return setError("Say why the line is ignored.");
    setSaving(true);
    setError("");
    try {
      await sendJson(`${BANK_FEED_API}/lines/${detail.line.id}/ignore`, "POST", { reason: reason.trim() });
      toast.success("Line ignored");
      onDone();
    } catch (err) {
      setError(errorText(err, "Could not ignore the line"));
    } finally {
      setSaving(false);
    }
  };
  if (!canEdit) return <p className="py-8 text-center text-sm text-slate-500">You can&apos;t change bank lines.</p>;
  return (
    <div className="max-w-xl space-y-3">
      <p className="text-sm text-slate-600 dark:text-slate-300">
        An ignored line needs no ledger entry and is left out of the lines to match. It can be brought back later.
      </p>
      <div className="flex flex-wrap gap-2">
        {reasons.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setReason(r)}
            className={`rounded-full border px-3 py-1 text-xs ${reason === r ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600 hover:border-emerald-300"}`}
          >
            {r}
          </button>
        ))}
      </div>
      <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={300} placeholder="Reason" className={`${inputClass} h-auto py-2`} />
      <ErrorNote message={error} />
      <button type="button" onClick={() => void ignore()} disabled={saving} className={outlineButton}>
        <Icon icon="tabler:eye-off" />
        {saving ? "…" : "Ignore this line"}
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ page */

export default function LineWorkspace({ id }: { id: string }) {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const confirm = useConfirm();
  const { can } = usePermissions();
  const { data, error, mutate } = useSWR<LineDetail, Error>(`${BANK_FEED_API}/lines/${id}`, fetchData<LineDetail>);
  const [tab, setTab] = useState<Tab>("match");
  const [busy, setBusy] = useState(false);
  const line = data?.line;
  const pending = useMemo(() => data?.entries.filter((e) => e.status === "pending") ?? [], [data]);
  const history = useMemo(() => data?.entries.filter((e) => e.status !== "pending") ?? [], [data]);
  const canEdit = can("bank_feed.edit");
  const back = `/${slug}/finance/bank-feed/transactions${line ? `?account=${line.account_id}` : ""}`;

  const act = async (title: string, url: string, method: "POST" | "DELETE", done: string, body?: unknown) => {
    if (!(await confirm({ title, confirmLabel: "Yes", tone: "warning" }))) return;
    setBusy(true);
    try {
      await sendJson(url, method, body);
      toast.success(done);
      await mutate();
    } catch (err) {
      toast.error(errorText(err, "Something went wrong"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <Breadcrumbs
        items={[
          { label: "Finance" },
          { label: "Bank Feed", href: `/${slug}/finance/bank-feed` },
          { label: "Transactions", href: back },
          { label: line ? shortDate(line.txn_date) : "Bank line" },
        ]}
      />
      <ErrorNote message={error?.message} />
      {line && data && (
        <>
          <RecordHeader
            icon={line.amount > 0 ? "tabler:arrow-down-left" : "tabler:arrow-up-right"}
            title={line.description || "(no description)"}
            subtitle={
              <>
                <span>{line.account_name}</span>·<span>{shortDate(line.txn_date)}</span>
                {line.reference && (
                  <>
                    ·<span className="font-mono">{line.reference}</span>
                  </>
                )}
                {line.counterparty && <>· <span>{line.counterparty}</span></>}·
                <Link href={`/${slug}/finance/bank-feed/imports/${line.import_id}`} className="text-emerald-700 hover:underline">
                  {line.import_no} line {line.line_no}
                </Link>
              </>
            }
            chip={<LineStatusChip status={line.status} />}
            actions={
              <>
                {line.status === "matched" && canEdit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act("Unmatch this line?", `${BANK_FEED_API}/lines/${id}/match`, "DELETE", "Unmatched")}
                    className={outlineButton}
                  >
                    <Icon icon="tabler:unlink" className="text-rose-600" />
                    Unmatch
                  </button>
                )}
                {line.status === "ignored" && canEdit && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void act("Bring this line back to match?", `${BANK_FEED_API}/lines/${id}/ignore`, "DELETE", "Line restored")}
                    className={outlineButton}
                  >
                    <Icon icon="tabler:arrow-back-up" className="text-emerald-600" />
                    Restore
                  </button>
                )}
                <button type="button" onClick={() => router.push(back)} className={outlineButton}>
                  Close
                </button>
              </>
            }
            tiles={[
              { icon: line.amount > 0 ? "tabler:cash-banknote" : "tabler:cash-banknote-off", label: line.amount > 0 ? "Money in" : "Money out", value: money(Math.abs(line.amount), line.currency) },
              { icon: "tabler:calendar", label: "Date", value: shortDate(line.txn_date) },
              { icon: "tabler:scale", label: "Running balance", value: money(line.balance, line.currency), sub: "from the statement" },
              {
                icon: "tabler:link",
                label: "Matched",
                value: money(line.matched_total, line.currency),
                sub: line.match_count ? `${line.match_count} ledger entr${line.match_count === 1 ? "y" : "ies"}` : "nothing yet",
              },
            ]}
          />

          <EmployeeFormLook>
            {line.status === "unmatched" && (
              <RecordTabs
                tabs={[
                  { id: "match" as Tab, label: "Match to Ledger", icon: "tabler:link", count: data.candidates.length },
                  { id: "create" as Tab, label: "Create Entry", icon: "tabler:file-plus" },
                  { id: "ignore" as Tab, label: "Ignore", icon: "tabler:eye-off" },
                ]}
                active={tab}
                onChange={setTab}
              >
                {tab === "match" && <MatchPanel detail={data} onDone={() => void mutate()} canEdit={canEdit} />}
                {tab === "create" && <CreatePanel detail={data} onDone={() => void mutate()} canCreate={can("bank_feed.create")} />}
                {tab === "ignore" && <IgnorePanel detail={data} onDone={() => void mutate()} canEdit={canEdit} />}
              </RecordTabs>
            )}

            {line.status === "proposed" &&
              pending.map((e) => (
                <EntryCard
                  key={e.id}
                  entry={e}
                  bankName={line.account_name}
                  currency={line.currency}
                  moneyIn={line.amount > 0}
                  canPost={data.can_post}
                  userId={data.user_id}
                  isAdmin={data.is_admin}
                  onChanged={() => void mutate()}
                />
              ))}

            {(line.status === "matched" || line.status === "reconciled") && (
              <Section
                title="Matched Ledger Entries"
                icon="tabler:link"
                description={line.status === "reconciled" ? `Reconciled in ${line.rec_no ?? "a reconciliation"}: unmatch is locked.` : undefined}
              >
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead className="text-left text-xs font-semibold text-slate-500">
                      <tr>
                        <th className="py-2">Date</th>
                        <th className="py-2">Document</th>
                        <th className="py-2">Description</th>
                        <th className="py-2">Party</th>
                        <th className="py-2">How</th>
                        <th className="py-2 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.matches.map((m) => (
                        <tr key={m.id} className="border-t border-slate-100 dark:border-slate-800">
                          <td className="py-2 tabular-nums">{shortDate(m.posting_date)}</td>
                          <td className="py-2 font-mono text-xs">{m.document_no ?? "—"}</td>
                          <td className="py-2">{m.description ?? "—"}</td>
                          <td className="py-2">{m.party_name || "—"}</td>
                          <td className="py-2 text-xs text-slate-500">{m.match_type === "created" ? "Created from the feed" : "Matched"}</td>
                          <td className="py-2 text-right">
                            <SignedAmount amount={m.amount} currency={line.currency} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Section>
            )}

            {line.status === "ignored" && (
              <Section title="Ignored" icon="tabler:eye-off">
                <p className="text-sm text-slate-700 dark:text-slate-300">{line.ignore_reason}</p>
              </Section>
            )}

            {history.length > 0 && (
              <div className="mt-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Entries proposed for this line</h3>
                <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
                  {history.map((e) => (
                    <EntryCard
                      key={e.id}
                      entry={e}
                      bankName={line.account_name}
                      currency={line.currency}
                      moneyIn={line.amount > 0}
                      canPost={data.can_post}
                      userId={data.user_id}
                      isAdmin={data.is_admin}
                      onChanged={() => void mutate()}
                    />
                  ))}
                </div>
              </div>
            )}
          </EmployeeFormLook>
        </>
      )}
      {!data && !error && <div className="h-64 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />}
    </div>
  );
}
