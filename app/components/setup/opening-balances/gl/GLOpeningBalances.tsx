// app/components/setup/opening-balances/gl/GLOpeningBalances.tsx
// G/L account opening balances: the trial balance at go-live for the accounts not covered by
// the customer, supplier, bank and stock opening balances. Listing + entry (shared pattern).

"use client";

import { useCallback, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import GLAccountLookupModal, { type GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";

import ObList, { statusTotals, type ObColumn, type ObRow, type ObTotal } from "../shared/ObList";
import ObEntry, { type EntryColumn, type ObLine, type PickerProps, type SummaryItem } from "../shared/ObEntry";
import { CurrencySelect, DrCr, fmt2, inputCls, newKey, NumberInput, PickerButton, round2, showDate, toNum, useCurrencies } from "../shared/ob-ui";

const API = "/api/finance/opening-balances/gl";
const NOUN = "G/L account opening balance";
const TITLE = "G/L Account Opening Balances";
const SUBTITLE = "Trial balance at go-live for the other G/L accounts.";
const ICON = "tabler:scale";

type GLRow = ObRow & {
  posting_date: string;
  document_no: string;
  external_ref_no: string;
  gl_account_id: string;
  gl_account_no: string;
  gl_account_name: string;
  currency_code: string;
  debit: number;
  credit: number;
  exchange_rate: number;
  amount_lcy: number;
};

type GLLine = ObLine & {
  gl_account_id: string;
  account_label: string;
  document_no: string;
  external_ref_no: string;
  currency_id: string;
  rate: string;
  debit: string;
  credit: string;
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const mapRow = (r: Record<string, unknown>): GLRow => ({
  id: String(r.id),
  status: r.status === "Posted" ? "Posted" : "Open",
  general_ledger_document_no: (r.general_ledger_document_no as string | null) ?? null,
  posting_date: String(r.posting_date ?? ""),
  document_no: String(r.document_no ?? ""),
  external_ref_no: String(r.external_ref_no ?? ""),
  gl_account_id: String(r.gl_account_id ?? ""),
  gl_account_no: String(r.gl_account_no ?? ""),
  gl_account_name: String(r.gl_account_name ?? ""),
  currency_code: String(r.currency_code ?? ""),
  debit: n(r.debit),
  credit: n(r.credit),
  exchange_rate: n(r.exchange_rate) || 1,
  amount_lcy: n(r.amount_lcy),
});

const searchText = (r: GLRow) => `${r.gl_account_no} ${r.gl_account_name} ${r.document_no} ${r.external_ref_no} ${r.general_ledger_document_no ?? ""}`;

const makeLine = (): GLLine => ({
  key: newKey(),
  gl_account_id: "",
  account_label: "",
  document_no: "",
  external_ref_no: "",
  currency_id: "",
  rate: "1",
  debit: "",
  credit: "",
});

/** Posted together as one journal: same date, and debit = credit. */
function checkPostTogether(rows: GLRow[]): string | null {
  if (new Set(rows.map((r) => r.posting_date)).size > 1) return "Lines posted together must have the same posting date.";
  const net = round2(rows.reduce((s, r) => s + r.amount_lcy, 0));
  if (Math.abs(net) >= 0.005) return `The selected lines don't balance (difference ${fmt2(Math.abs(net))}). Select lines whose debits equal their credits.`;
  return null;
}

function GLPickers({ picker, close, update }: PickerProps<GLLine>) {
  if (picker?.kind !== "account") return null;
  return (
    <GLAccountLookupModal
      open
      onClose={close}
      onSelect={(a: GLAccountLookupRecord) => {
        update(picker.key, { gl_account_id: a.id, account_label: `${a.code} – ${a.name}` });
        close();
      }}
    />
  );
}

export default function GLOpeningBalances() {
  const cur = useCurrencies();
  const [view, setView] = useState<{ mode: "list" } | { mode: "new" } | { mode: "edit"; row: GLRow }>({ mode: "list" });
  const [reloadKey, setReloadKey] = useState(0);

  const rate = useCallback((l: GLLine) => (l.currency_id ? toNum(l.rate) : 1), []);
  const lcy = useCallback((l: GLLine) => ({ debit: round2(toNum(l.debit) * rate(l)), credit: round2(toNum(l.credit) * rate(l)) }), [rate]);

  const listColumns = useMemo<ObColumn<GLRow>[]>(
    () => [
      { label: "Posting Date", className: "whitespace-nowrap", render: (r) => showDate(r.posting_date) },
      {
        label: "G/L Account",
        render: (r) => (
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900 dark:text-white">{r.gl_account_name}</p>
            <p className="text-xs text-slate-500">{r.gl_account_no}</p>
          </div>
        ),
      },
      { label: "Document No.", render: (r) => r.document_no || <span className="text-slate-400">—</span> },
      { label: "Debit", align: "right", render: (r) => (r.debit ? `${r.currency_code !== cur.baseCode ? `${r.currency_code} ` : ""}${fmt2(r.debit)}` : "") },
      { label: "Credit", align: "right", render: (r) => (r.credit ? `${r.currency_code !== cur.baseCode ? `${r.currency_code} ` : ""}${fmt2(r.credit)}` : "") },
      { label: `Amount (${cur.baseCode || "base"})`, align: "right", render: (r) => <DrCr value={r.amount_lcy} /> },
    ],
    [cur.baseCode],
  );

  const totals = useCallback(
    (rows: GLRow[]): ObTotal[] => {
      const open = rows.filter((r) => r.status === "Open");
      const debit = round2(open.reduce((s, r) => s + Math.max(r.amount_lcy, 0), 0));
      const credit = round2(open.reduce((s, r) => s + Math.max(-r.amount_lcy, 0), 0));
      const diff = round2(debit - credit);
      const balanced = Math.abs(diff) < 0.005;
      return [
        ...statusTotals(rows),
        { label: `Open Debit (${cur.baseCode || "base"})`, value: fmt2(debit), sub: `Cr ${fmt2(credit)}`, icon: "tabler:arrows-exchange" },
        {
          label: "Open Lines Balance",
          value: balanced ? "Balanced" : fmt2(Math.abs(diff)),
          icon: "tabler:scale",
          aside: balanced
            ? { text: "Ready", hint: "Debit = credit", tone: "good" }
            : { text: diff > 0 ? "Dr higher" : "Cr higher", hint: "Must balance to post", tone: "warn" },
        },
      ];
    },
    [cur.baseCode],
  );

  const entryColumns = useMemo<EntryColumn<GLLine>[]>(
    () => [
      {
        label: "G/L Account",
        className: "w-[26%]",
        cell: (l, api) => (
          <PickerButton
            label={l.account_label}
            placeholder="Select account"
            onClick={() => api.openPicker("account")}
            disabled={api.readOnly}
            invalid={api.problem === "Choose the account"}
          />
        ),
      },
      {
        label: "Document No.",
        className: "w-36",
        cell: (l, api) => <input value={l.document_no} onChange={(e) => api.update({ document_no: e.target.value })} disabled={api.readOnly} maxLength={50} className={inputCls} />,
      },
      {
        label: "External Ref.",
        className: "w-32",
        cell: (l, api) => (
          <input value={l.external_ref_no} onChange={(e) => api.update({ external_ref_no: e.target.value })} disabled={api.readOnly} maxLength={50} className={inputCls} />
        ),
      },
      {
        label: "Currency",
        className: "w-24",
        cell: (l, api) => (
          <CurrencySelect value={l.currency_id} cur={cur} disabled={api.readOnly} onChange={(id) => api.update({ currency_id: cur.byId(id)?.is_base ? "" : id, rate: cur.rateOf(id) })} />
        ),
      },
      {
        label: "Rate",
        className: "w-24",
        align: "right",
        cell: (l, api) =>
          l.currency_id ? (
            <NumberInput value={l.rate} onChange={(v) => api.update({ rate: v })} disabled={api.readOnly} invalid={api.problem === "Enter the exchange rate"} />
          ) : (
            <p className="flex h-10 items-center justify-end px-3 text-sm text-slate-400">1</p>
          ),
      },
      {
        label: "Debit",
        className: "w-36",
        align: "right",
        cell: (l, api) => (
          <NumberInput
            value={l.debit}
            onChange={(v) => api.update(toNum(v) > 0 ? { debit: v, credit: "" } : { debit: v })}
            disabled={api.readOnly}
            invalid={api.problem === "Enter a debit or a credit"}
          />
        ),
      },
      {
        label: "Credit",
        className: "w-36",
        align: "right",
        cell: (l, api) => (
          <NumberInput
            value={l.credit}
            onChange={(v) => api.update(toNum(v) > 0 ? { credit: v, debit: "" } : { credit: v })}
            disabled={api.readOnly}
            invalid={api.problem === "Enter a debit or a credit"}
          />
        ),
      },
      {
        label: `Amount (${cur.baseCode || "base"})`,
        className: "w-36",
        align: "right",
        cell: (l) => {
          const v = lcy(l);
          return (
            <p className="flex h-10 items-center justify-end rounded-lg bg-emerald-50/70 px-3 text-sm dark:bg-emerald-950/30">
              <DrCr value={round2(v.debit - v.credit)} />
            </p>
          );
        },
      },
    ],
    [cur, lcy],
  );

  const problem = useCallback((l: GLLine) => {
    if (!l.gl_account_id) return "Choose the account";
    if (toNum(l.debit) <= 0 && toNum(l.credit) <= 0) return "Enter a debit or a credit";
    if (l.currency_id && toNum(l.rate) <= 0) return "Enter the exchange rate";
    return null;
  }, []);

  const toPayload = useCallback(
    (l: GLLine, postingDate: string) => ({
      gl_account_id: l.gl_account_id,
      posting_date: postingDate,
      document_no: l.document_no.trim(),
      external_ref_no: l.external_ref_no.trim(),
      currency_id: l.currency_id,
      exchange_rate: l.currency_id ? toNum(l.rate) : 1,
      debit: round2(toNum(l.debit)),
      credit: round2(toNum(l.credit)),
    }),
    [],
  );

  const totalsOf = useCallback(
    (lines: GLLine[]) => {
      const debit = round2(lines.reduce((s, l) => s + lcy(l).debit, 0));
      const credit = round2(lines.reduce((s, l) => s + lcy(l).credit, 0));
      return { debit, credit, diff: round2(debit - credit) };
    },
    [lcy],
  );

  const summary = useCallback(
    (lines: GLLine[]): SummaryItem[] => {
      const t = totalsOf(lines);
      const balanced = t.debit > 0 && Math.abs(t.diff) < 0.005;
      return [
        { label: "Lines", value: lines.length },
        { label: `Total Debit (${cur.baseCode})`, value: fmt2(t.debit) },
        { label: `Total Credit (${cur.baseCode})`, value: fmt2(t.credit) },
        {
          label: "Balance",
          strong: true,
          value: balanced ? (
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
              <Icon icon="tabler:check" className="h-4 w-4" />
              Balanced
            </span>
          ) : t.debit || t.credit ? (
            <span className="text-amber-700 dark:text-amber-400">Out by {fmt2(Math.abs(t.diff))}</span>
          ) : (
            "—"
          ),
        },
      ];
    },
    [totalsOf, cur.baseCode],
  );

  const postProblem = useCallback(
    (lines: GLLine[]) => {
      const t = totalsOf(lines);
      return Math.abs(t.diff) >= 0.005 ? `The lines don't balance (out by ${fmt2(Math.abs(t.diff))}). Save them as a draft, or add the missing lines before posting.` : null;
    },
    [totalsOf],
  );

  const editLine = (r: GLRow): GLLine => {
    const c = r.currency_code && r.currency_code !== cur.baseCode ? cur.byCode(r.currency_code) : undefined;
    return {
      key: newKey(),
      id: r.id,
      gl_account_id: r.gl_account_id,
      account_label: `${r.gl_account_no} – ${r.gl_account_name}`,
      document_no: r.document_no,
      external_ref_no: r.external_ref_no,
      currency_id: c?.id ?? "",
      rate: String(r.exchange_rate || 1),
      debit: r.debit ? String(r.debit) : "",
      credit: r.credit ? String(r.credit) : "",
    };
  };

  const close = (saved: boolean) => {
    setView({ mode: "list" });
    if (saved) setReloadKey((k) => k + 1);
  };

  return view.mode === "list" ? (
    <ObList<GLRow>
      title={TITLE}
      subtitle={SUBTITLE}
      icon={ICON}
      noun={NOUN}
      apiBase={API}
      columns={listColumns}
      mapRow={mapRow}
      searchText={searchText}
      totals={totals}
      checkPostTogether={checkPostTogether}
      reloadKey={reloadKey}
      note="Selected lines are posted together as one general journal, so they must have the same posting date and balance. Receivable, payable and stock accounts are entered under the Customer, Supplier and Stock opening balances instead."
      onAdd={() => setView({ mode: "new" })}
      onEdit={(row) => setView({ mode: "edit", row })}
    />
  ) : (
    <ObEntry<GLLine>
      title={view.mode === "edit" ? "Edit G/L Opening Balance" : `New ${TITLE}`}
      subtitle={SUBTITLE}
      icon={ICON}
      noun={NOUN}
      apiBase={API}
      editLine={view.mode === "edit" ? editLine(view.row) : null}
      editDate={view.mode === "edit" ? view.row.posting_date : undefined}
      editLabel={view.mode === "edit" ? view.row.gl_account_no : undefined}
      makeLine={makeLine}
      Pickers={GLPickers}
      columns={entryColumns}
      problem={problem}
      toPayload={toPayload}
      summary={summary}
      postProblem={postProblem}
      allowPost={view.mode !== "edit"}
      minWidth={1150}
      emptyText='Use "Add Line" to enter account balances.'
      sideNote={
        <ul className="list-disc space-y-1.5 pl-4">
          <li>Enter each account&apos;s balance once: debit for assets and expenses, credit for liabilities, equity and income.</li>
          <li>Save &amp; Post needs the lines to balance. A changed line is posted from the list, together with lines that balance it.</li>
          <li>Receivable, payable and stock accounts can&apos;t be used here.</li>
        </ul>
      }
      onClose={close}
    />
  );
}
