// app/components/setup/opening-balances/bank/BankOpeningBalances.tsx
// Bank opening balances: what is in (or overdrawn on) each bank G/L account at go-live,
// per customer / supplier payment or refund. Listing + entry screen (shared pattern).

"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";

import GLAccountLookupModal, { type GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";
import CustomerLookupModal, { type CustomerLookupItem } from "@/app/components/shared/modals/CustomerLookupModal";
import SupplierLookupModal, { type SupplierLookupItem } from "@/app/components/shared/modals/SupplierLookupModal";
import { BANK_DOC_TYPES } from "@/lib/finance/opening-balance-rules";

import ObList, { statusTotals, type ObColumn, type ObRow, type ObTotal } from "../shared/ObList";
import ObEntry, { type EntryColumn, type ObLine, type PickerProps, type SummaryItem } from "../shared/ObEntry";
import {
  CurrencySelect,
  DrCr,
  drCrText,
  fmt2,
  inputCls,
  newKey,
  NumberInput,
  PickerButton,
  round2,
  showDate,
  toNum,
  useCurrencies,
  type Currencies,
} from "../shared/ob-ui";

const API = "/api/finance/opening-balances/bank";
const NOUN = "bank opening balance";
// const NOUN = "";
const TITLE = "Bank Opening Balances";
const SUBTITLE = "Money in, or overdrawn on, each bank account at go-live.";
const ICON = "tabler:building-bank";

type BankRow = ObRow & {
  bank_gl_account_id: string;
  bank_gl_code: string;
  bank_gl_name: string;
  party_type: "customer" | "supplier";
  party_id: string;
  party_code: string;
  party_name: string;
  posting_date: string;
  doc_type: string;
  doc_no: string;
  external_ref_no: string;
  description: string;
  currency_id: string;
  currency_code: string;
  debit: number;
  credit: number;
  exchange_rate: number;
  amount_lcy: number;
};

type BankLine = ObLine & {
  bank_gl_account_id: string;
  bank_label: string;
  party_type: "customer" | "supplier";
  party_id: string;
  party_label: string;
  doc_type: string;
  doc_no: string;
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

const mapRow = (r: Record<string, unknown>): BankRow => ({
  id: String(r.id),
  status: r.status === "Posted" ? "Posted" : "Open",
  general_ledger_document_no: (r.general_ledger_document_no as string | null) ?? null,
  bank_gl_account_id: String(r.bank_gl_account_id ?? ""),
  bank_gl_code: String(r.bank_gl_code ?? ""),
  bank_gl_name: String(r.bank_gl_name ?? ""),
  party_type: r.party_type === "supplier" ? "supplier" : "customer",
  party_id: String(r.party_id ?? ""),
  party_code: String(r.party_code ?? ""),
  party_name: String(r.party_name ?? ""),
  posting_date: String(r.posting_date ?? ""),
  doc_type: String(r.doc_type ?? ""),
  doc_no: String(r.doc_no ?? ""),
  external_ref_no: String(r.external_ref_no ?? ""),
  description: String(r.description ?? ""),
  currency_id: String(r.currency_id ?? ""),
  currency_code: String(r.currency_code ?? ""),
  debit: n(r.debit),
  credit: n(r.credit),
  exchange_rate: n(r.exchange_rate) || 1,
  amount_lcy: n(r.amount_lcy),
});

const searchText = (r: BankRow) =>
  `${r.bank_gl_code} ${r.bank_gl_name} ${r.party_code} ${r.party_name} ${r.doc_type} ${r.doc_no} ${r.external_ref_no} ${r.general_ledger_document_no ?? ""}`;

const label = (code: string | undefined | null, name: string) => (code ? `${code} – ${name}` : name);

const makeLine = (): BankLine => ({
  key: newKey(),
  bank_gl_account_id: "",
  bank_label: "",
  party_type: "customer",
  party_id: "",
  party_label: "",
  doc_type: "Payment",
  doc_no: "",
  external_ref_no: "",
  currency_id: "",
  rate: "1",
  debit: "",
  credit: "",
});

const Ctx = createContext<Currencies | null>(null);

function BankPickers({ picker, close, update }: PickerProps<BankLine>) {
  const cur = useContext(Ctx);
  if (!picker) return null;
  if (picker.kind === "bank") {
    return (
      <GLAccountLookupModal
        open
        onClose={close}
        onSelect={(a: GLAccountLookupRecord) => {
          update(picker.key, { bank_gl_account_id: a.id, bank_label: label(a.code, a.name) });
          close();
        }}
      />
    );
  }
  const pick = (p: { id: string; code?: string; name: string; currency_id?: string }) => {
    const currencyId = p.currency_id && cur?.byId(p.currency_id) && !cur.byId(p.currency_id)?.is_base ? p.currency_id : "";
    update(picker.key, { party_id: p.id, party_label: label(p.code, p.name), currency_id: currencyId, rate: currencyId && cur ? cur.rateOf(currencyId) : "1" });
    close();
  };
  if (picker.kind === "customer") {
    return <CustomerLookupModal open onClose={close} onSelect={(c: CustomerLookupItem) => pick({ id: c.id, code: c.customer_code, name: c.name, currency_id: c.currency_id })} />;
  }
  if (picker.kind === "supplier") {
    return <SupplierLookupModal open onClose={close} onSelect={(s: SupplierLookupItem) => pick({ id: s.id, code: s.supplier_code, name: s.name, currency_id: s.currency_id })} />;
  }
  return null;
}

export default function BankOpeningBalances() {
  const cur = useCurrencies();
  const [view, setView] = useState<{ mode: "list" } | { mode: "new" } | { mode: "edit"; row: BankRow }>({ mode: "list" });
  const [reloadKey, setReloadKey] = useState(0);

  const rate = useCallback((l: BankLine) => (l.currency_id ? toNum(l.rate) : 1), []);
  const lcy = useCallback((l: BankLine) => round2((toNum(l.debit) - toNum(l.credit)) * rate(l)), [rate]);

  const listColumns = useMemo<ObColumn<BankRow>[]>(
    () => [
      { label: "Posting Date", className: "whitespace-nowrap", render: (r) => showDate(r.posting_date) },
      {
        label: "Bank Account",
        render: (r) => (
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900 dark:text-white">{r.bank_gl_name || "—"}</p>
            {r.bank_gl_code && <p className="text-xs text-slate-500">{r.bank_gl_code}</p>}
          </div>
        ),
      },
      {
        label: "Customer / Supplier",
        render: (r) => (
          <div className="min-w-0">
            <p className="truncate text-slate-900 dark:text-white">{r.party_name}</p>
            <p className="text-xs capitalize text-slate-500">
              {r.party_type}
              {r.party_code ? ` · ${r.party_code}` : ""}
            </p>
          </div>
        ),
      },
      { label: "Document", render: (r) => `${r.doc_type}${r.doc_no ? ` ${r.doc_no}` : ""}` },
      {
        label: "Amount",
        align: "right",
        render: (r) => (
          <span className="whitespace-nowrap">
            <span className="mr-1 text-xs text-slate-500">{r.currency_code}</span>
            <DrCr value={r.debit - r.credit} />
          </span>
        ),
      },
      { label: `Amount (${cur.baseCode || "base"})`, align: "right", render: (r) => <DrCr value={r.amount_lcy} /> },
    ],
    [cur.baseCode],
  );

  const totals = useCallback(
    (rows: BankRow[]): ObTotal[] => [
      ...statusTotals(rows),
      { label: "Bank Accounts", value: new Set(rows.map((r) => r.bank_gl_account_id)).size.toLocaleString("en-GB"), icon: "tabler:building-bank" },
      {
        label: `Net Balance (${cur.baseCode || "base"})`,
        value: drCrText(round2(rows.reduce((s, r) => s + r.amount_lcy, 0))),
        icon: "tabler:scale",
        aside: { text: "In bank", hint: "Dr = money in" },
      },
    ],
    [cur.baseCode],
  );

  const entryColumns = useMemo<EntryColumn<BankLine>[]>(
    () => [
      {
        label: "Bank Account",
        className: "w-[18%]",
        cell: (l, api) => (
          <PickerButton
            label={l.bank_label}
            placeholder="Select bank account"
            onClick={() => api.openPicker("bank")}
            disabled={api.readOnly}
            invalid={api.problem === "Choose the bank account"}
          />
        ),
      },
      {
        label: "Party Type",
        className: "w-32",
        cell: (l, api) => (
          <select
            value={l.party_type}
            onChange={(e) => api.update({ party_type: e.target.value === "supplier" ? "supplier" : "customer", party_id: "", party_label: "" })}
            disabled={api.readOnly}
            className={`${inputCls} px-2`}
          >
            <option value="customer">Customer</option>
            <option value="supplier">Supplier</option>
          </select>
        ),
      },
      {
        label: "Customer / Supplier",
        className: "w-[18%]",
        cell: (l, api) => (
          <PickerButton
            label={l.party_label}
            placeholder={`Select ${l.party_type}`}
            onClick={() => api.openPicker(l.party_type)}
            disabled={api.readOnly}
            invalid={api.problem === "Choose the customer or supplier"}
          />
        ),
      },
      {
        label: "Document",
        className: "w-32",
        cell: (l, api) => (
          <select value={l.doc_type} onChange={(e) => api.update({ doc_type: e.target.value })} disabled={api.readOnly} className={`${inputCls} px-2`}>
            {BANK_DOC_TYPES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        ),
      },
      {
        label: "Document No.",
        className: "w-32",
        cell: (l, api) => <input value={l.doc_no} onChange={(e) => api.update({ doc_no: e.target.value })} disabled={api.readOnly} maxLength={50} className={inputCls} />,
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
        label: "Debit (in)",
        className: "w-32",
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
        label: "Credit (out)",
        className: "w-32",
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
        cell: (l) => (
          <p className="flex h-10 items-center justify-end rounded-lg bg-emerald-50/70 px-3 text-sm dark:bg-emerald-950/30">
            <DrCr value={lcy(l)} />
          </p>
        ),
      },
    ],
    [cur, lcy],
  );

  const problem = useCallback((l: BankLine) => {
    if (!l.bank_gl_account_id) return "Choose the bank account";
    if (!l.party_id) return "Choose the customer or supplier";
    if (toNum(l.debit) <= 0 && toNum(l.credit) <= 0) return "Enter a debit or a credit";
    if (l.currency_id && toNum(l.rate) <= 0) return "Enter the exchange rate";
    return null;
  }, []);

  const toPayload = useCallback(
    (l: BankLine, postingDate: string) => ({
      bank_gl_account_id: l.bank_gl_account_id,
      party_type: l.party_type,
      party_id: l.party_id,
      posting_date: postingDate,
      doc_type: l.doc_type,
      doc_no: l.doc_no.trim(),
      external_ref_no: l.external_ref_no.trim(),
      currency_id: l.currency_id,
      exchange_rate: l.currency_id ? toNum(l.rate) : 1,
      debit: round2(toNum(l.debit)),
      credit: round2(toNum(l.credit)),
    }),
    [],
  );

  const summary = useCallback(
    (lines: BankLine[]): SummaryItem[] => {
      const values = lines.map(lcy);
      const debit = round2(values.reduce((s, v) => s + Math.max(v, 0), 0));
      const credit = round2(values.reduce((s, v) => s + Math.max(-v, 0), 0));
      return [
        { label: "Lines", value: lines.length },
        { label: "Bank accounts", value: new Set(lines.map((l) => l.bank_gl_account_id).filter(Boolean)).size },
        { label: `Debit (${cur.baseCode})`, value: fmt2(debit) },
        { label: `Credit (${cur.baseCode})`, value: fmt2(credit) },
        { label: "Net balance", value: <DrCr value={round2(debit - credit)} />, strong: true },
      ];
    },
    [lcy, cur.baseCode],
  );

  const editLine = (r: BankRow): BankLine => ({
    key: newKey(),
    id: r.id,
    bank_gl_account_id: r.bank_gl_account_id,
    bank_label: label(r.bank_gl_code, r.bank_gl_name),
    party_type: r.party_type,
    party_id: r.party_id,
    party_label: label(r.party_code, r.party_name),
    doc_type: (BANK_DOC_TYPES as readonly string[]).includes(r.doc_type) ? r.doc_type : "Payment",
    doc_no: r.doc_no,
    external_ref_no: r.external_ref_no,
    currency_id: r.currency_id && !cur.byId(r.currency_id)?.is_base ? r.currency_id : "",
    rate: String(r.exchange_rate || 1),
    debit: r.debit ? String(r.debit) : "",
    credit: r.credit ? String(r.credit) : "",
  });

  const close = (saved: boolean) => {
    setView({ mode: "list" });
    if (saved) setReloadKey((k) => k + 1);
  };

  return (
    <Ctx.Provider value={cur}>
      {view.mode === "list" ? (
        <ObList<BankRow>
          title={TITLE}
          subtitle={SUBTITLE}
          icon={ICON}
          noun={NOUN}
          apiBase={API}
          columns={listColumns}
          mapRow={mapRow}
          searchText={searchText}
          totals={totals}
          reloadKey={reloadKey}
          note="Posting debits the bank account (money in) or credits it (overdraft) against the Opening Balance Equity account. Each line is posted as its own journal."
          onAdd={() => setView({ mode: "new" })}
          onEdit={(row) => setView({ mode: "edit", row })}
        />
      ) : (
        <ObEntry<BankLine>
          title={view.mode === "edit" ? "Edit Bank Opening Balance" : `New ${TITLE}`}
          subtitle={SUBTITLE}
          icon={ICON}
          noun={NOUN}
          apiBase={API}
          editLine={view.mode === "edit" ? editLine(view.row) : null}
          editDate={view.mode === "edit" ? view.row.posting_date : undefined}
          editLabel={view.mode === "edit" ? view.row.doc_no || view.row.bank_gl_name : undefined}
          makeLine={makeLine}
          Pickers={BankPickers}
          columns={entryColumns}
          problem={problem}
          toPayload={toPayload}
          summary={summary}
          minWidth={1380}
          emptyText='Use "Add Line" to enter a bank balance.'
          sideNote={
            <ul className="list-disc space-y-1.5 pl-4">
              <li>Debit = money in the bank; credit = an overdraft.</li>
              <li>Amounts are in the line currency and converted with the rate.</li>
              <li>The offset goes to the Opening Balance Equity account set in Global Finance Setup.</li>
            </ul>
          }
          onClose={close}
        />
      )}
    </Ctx.Provider>
  );
}
