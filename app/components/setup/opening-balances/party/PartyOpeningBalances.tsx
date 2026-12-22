// app/components/setup/opening-balances/party/PartyOpeningBalances.tsx
// Customer / Supplier opening balances: open invoices, credit notes, payments and refunds
// carried over from the old system. Listing + entry screen (shared opening balance pattern).

"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import CustomerLookupModal, { type CustomerLookupItem } from "@/app/components/shared/modals/CustomerLookupModal";
import SupplierLookupModal, { type SupplierLookupItem } from "@/app/components/shared/modals/SupplierLookupModal";
import { PARTY_DOC_TYPES, partyDocSide, type ObPartyType } from "@/lib/finance/opening-balance-rules";

import ObList, { statusTotals, type ObColumn, type ObRow, type ObTotal } from "../shared/ObList";
import ObEntry, { type AddControlsProps, type EntryColumn, type ObLine, type PickerProps, type SummaryItem } from "../shared/ObEntry";
import {
  btnOutline,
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

/* ------------------------------------------------------------------ types */

type PartyRow = ObRow & {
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

type PartyLine = ObLine & {
  party_id: string;
  party_label: string;
  doc_type: string;
  doc_no: string;
  external_ref_no: string;
  description: string;
  /** "" = base currency */
  currency_id: string;
  rate: string;
  amount: string;
};

const TEXT: Record<ObPartyType, { title: string; noun: string; party: string; plural: string; icon: string; subtitle: string }> = {
  customer: {
    title: "Customer Opening Balances",
    noun: "customer opening balance",
    party: "Customer",
    plural: "Customers",
    icon: "tabler:user-dollar",
    subtitle: "Open customer invoices, credit notes and payments at go-live.",
  },
  supplier: {
    title: "Supplier Opening Balances",
    noun: "supplier opening balance",
    party: "Supplier",
    plural: "Suppliers",
    icon: "tabler:truck-delivery",
    subtitle: "Open supplier invoices, credit notes and payments at go-live.",
  },
};

const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const mapRow = (r: Record<string, unknown>): PartyRow => ({
  id: String(r.id),
  status: r.status === "Posted" ? "Posted" : "Open",
  general_ledger_document_no: (r.general_ledger_document_no as string | null) ?? null,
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

const searchText = (r: PartyRow) => `${r.party_code} ${r.party_name} ${r.doc_type} ${r.doc_no} ${r.external_ref_no} ${r.general_ledger_document_no ?? ""}`;

/* ------------------------------------------------------------------ context for lookups */

const Ctx = createContext<{ partyType: ObPartyType; cur: Currencies } | null>(null);

function useCtx() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("PartyOpeningBalances context missing");
  return ctx;
}

type PickedParty = { id: string; code?: string; name: string; currency_id?: string };

const partyLabel = (p: { code?: string | null; name: string }) => (p.code ? `${p.code} – ${p.name}` : p.name);

function lineForParty(partyType: ObPartyType, cur: Currencies, p: PickedParty): PartyLine {
  const currencyId = p.currency_id && cur.byId(p.currency_id) && !cur.byId(p.currency_id)?.is_base ? p.currency_id : "";
  return {
    key: newKey(),
    party_id: p.id,
    party_label: partyLabel(p),
    doc_type: "Invoice",
    doc_no: "",
    external_ref_no: "",
    description: "",
    currency_id: currencyId,
    rate: currencyId ? cur.rateOf(currencyId) : "1",
    amount: "",
  };
}

function PartyLookup({
  partyType,
  multiple,
  onClose,
  onPick,
}: {
  partyType: ObPartyType;
  multiple: boolean;
  onClose: () => void;
  onPick: (parties: PickedParty[]) => void;
}) {
  if (partyType === "customer") {
    return (
      <CustomerLookupModal
        open
        multiple={multiple}
        onClose={onClose}
        onSelect={(c: CustomerLookupItem) => onPick([{ id: c.id, code: c.customer_code, name: c.name, currency_id: c.currency_id }])}
        onSelectMultiple={(list: CustomerLookupItem[]) => onPick(list.map((c) => ({ id: c.id, code: c.customer_code, name: c.name, currency_id: c.currency_id })))}
      />
    );
  }
  return (
    <SupplierLookupModal
      open
      multiple={multiple}
      onClose={onClose}
      onSelect={(s: SupplierLookupItem) => onPick([{ id: s.id, code: s.supplier_code, name: s.name, currency_id: s.currency_id }])}
      onSelectMultiple={(list: SupplierLookupItem[]) => onPick(list.map((s) => ({ id: s.id, code: s.supplier_code, name: s.name, currency_id: s.currency_id })))}
    />
  );
}

function AddParties({ add, disabled }: AddControlsProps<PartyLine>) {
  const { partyType, cur } = useCtx();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={disabled} className={btnOutline}>
        <Icon icon="tabler:users-plus" className="h-4 w-4" />
        Add {TEXT[partyType].plural}
      </button>
      {open && (
        <PartyLookup
          partyType={partyType}
          multiple
          onClose={() => setOpen(false)}
          onPick={(parties) => {
            add(parties.map((p) => lineForParty(partyType, cur, p)));
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function PartyPickers({ picker, close, update }: PickerProps<PartyLine>) {
  const { partyType, cur } = useCtx();
  if (picker?.kind !== "party") return null;
  return (
    <PartyLookup
      partyType={partyType}
      multiple={false}
      onClose={close}
      onPick={([p]) => {
        if (p) {
          const fresh = lineForParty(partyType, cur, p);
          update(picker.key, { party_id: p.id, party_label: fresh.party_label, currency_id: fresh.currency_id, rate: fresh.rate });
        }
        close();
      }}
    />
  );
}

/* ------------------------------------------------------------------ component */

export default function PartyOpeningBalances({ partyType }: { partyType: ObPartyType }) {
  const t = TEXT[partyType];
  const apiBase = `/api/finance/opening-balances/${partyType}`;
  const cur = useCurrencies();
  const [view, setView] = useState<{ mode: "list" } | { mode: "new" } | { mode: "edit"; row: PartyRow }>({ mode: "list" });
  const [reloadKey, setReloadKey] = useState(0);

  const rate = useCallback((l: PartyLine) => (l.currency_id ? toNum(l.rate) : 1), []);
  const side = useCallback((l: PartyLine) => partyDocSide(partyType, l.doc_type), [partyType]);
  /** Signed base-currency amount (debit +, credit −). */
  const lcy = useCallback((l: PartyLine) => round2(toNum(l.amount) * rate(l)) * (side(l) === "debit" ? 1 : -1), [rate, side]);

  /* ---------- list */

  const listColumns = useMemo<ObColumn<PartyRow>[]>(
    () => [
      { label: "Posting Date", className: "whitespace-nowrap", render: (r) => showDate(r.posting_date) },
      {
        label: t.party,
        render: (r) => (
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900 dark:text-white">{r.party_name}</p>
            {r.party_code && <p className="text-xs text-slate-500">{r.party_code}</p>}
          </div>
        ),
      },
      { label: "Document", render: (r) => <span className="whitespace-nowrap">{r.doc_type}</span> },
      { label: "Document No.", render: (r) => r.doc_no || <span className="text-slate-400">—</span> },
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
    [t.party, cur.baseCode],
  );

  const totals = useCallback(
    (rows: PartyRow[]): ObTotal[] => {
      const net = round2(rows.reduce((s, r) => s + r.amount_lcy, 0));
      return [
        ...statusTotals(rows),
        { label: t.plural, value: new Set(rows.map((r) => r.party_id)).size.toLocaleString("en-GB"), icon: partyType === "customer" ? "tabler:users" : "tabler:truck" },
        {
          label: `Net Balance (${cur.baseCode || "base"})`,
          value: drCrText(net),
          icon: "tabler:scale",
          aside: { text: partyType === "customer" ? "Receivable" : "Payable", hint: partyType === "customer" ? "Dr = owed to you" : "Cr = you owe" },
        },
      ];
    },
    [t.plural, cur.baseCode, partyType],
  );

  /* ---------- entry */

  const entryColumns = useMemo<EntryColumn<PartyLine>[]>(
    () => [
      {
        label: t.party,
        className: "w-[22%]",
        cell: (l, api) => (
          <PickerButton
            label={l.party_label}
            placeholder={`Select ${t.party.toLowerCase()}`}
            onClick={() => api.openPicker("party")}
            disabled={api.readOnly}
            invalid={api.problem === `Choose the ${t.party.toLowerCase()}`}
          />
        ),
      },
      {
        label: "Document",
        className: "w-36",
        cell: (l, api) => (
          <select value={l.doc_type} onChange={(e) => api.update({ doc_type: e.target.value })} disabled={api.readOnly} className={`${inputCls} px-2`}>
            {PARTY_DOC_TYPES.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        ),
      },
      {
        label: "Document No.",
        className: "w-36",
        cell: (l, api) => (
          <input value={l.doc_no} onChange={(e) => api.update({ doc_no: e.target.value })} disabled={api.readOnly} maxLength={50} placeholder="e.g. INV-1001" className={inputCls} />
        ),
      },
      {
        label: "External Ref.",
        className: "w-32",
        cell: (l, api) => (
          <input value={l.external_ref_no} onChange={(e) => api.update({ external_ref_no: e.target.value })} disabled={api.readOnly} maxLength={50} className={inputCls} />
        ),
      },
      {
        label: "Description",
        cell: (l, api) => (
          <input value={l.description} onChange={(e) => api.update({ description: e.target.value })} disabled={api.readOnly} maxLength={250} placeholder="Optional" className={inputCls} />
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
            <NumberInput value={l.rate} onChange={(v) => api.update({ rate: v })} disabled={api.readOnly} invalid={api.problem === "Enter the exchange rate"} title={`${cur.baseCode} per 1 unit`} />
          ) : (
            <p className="flex h-10 items-center justify-end px-3 text-sm text-slate-400">1</p>
          ),
      },
      {
        label: "Amount",
        className: "w-36",
        align: "right",
        cell: (l, api) => (
          <div className="relative">
            <NumberInput value={l.amount} onChange={(v) => api.update({ amount: v })} disabled={api.readOnly} invalid={api.problem === "Enter the amount"} />
            <span
              className={`pointer-events-none absolute -top-2 right-2 rounded bg-white px-1 text-[10px] font-bold dark:bg-slate-950 ${side(l) === "debit" ? "text-emerald-700" : "text-amber-700"}`}
            >
              {side(l) === "debit" ? "Dr" : "Cr"}
            </span>
          </div>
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
    [t.party, cur, side, lcy],
  );

  const problem = useCallback(
    (l: PartyLine) => {
      if (!l.party_id) return `Choose the ${t.party.toLowerCase()}`;
      if (toNum(l.amount) <= 0) return "Enter the amount";
      if (l.currency_id && toNum(l.rate) <= 0) return "Enter the exchange rate";
      return null;
    },
    [t.party],
  );

  const toPayload = useCallback(
    (l: PartyLine, postingDate: string) => {
      const amt = round2(toNum(l.amount));
      return {
        party_id: l.party_id,
        posting_date: postingDate,
        doc_type: l.doc_type,
        doc_no: l.doc_no.trim(),
        external_ref_no: l.external_ref_no.trim(),
        description: l.description.trim(),
        currency_id: l.currency_id,
        exchange_rate: l.currency_id ? toNum(l.rate) : 1,
        debit: side(l) === "debit" ? amt : 0,
        credit: side(l) === "credit" ? amt : 0,
      };
    },
    [side],
  );

  const summary = useCallback(
    (lines: PartyLine[]): SummaryItem[] => {
      const debit = round2(lines.reduce((s, l) => s + Math.max(lcy(l), 0), 0));
      const credit = round2(lines.reduce((s, l) => s + Math.max(-lcy(l), 0), 0));
      return [
        { label: "Lines", value: lines.length },
        { label: t.plural, value: new Set(lines.map((l) => l.party_id).filter(Boolean)).size },
        { label: `Debit (${cur.baseCode})`, value: fmt2(debit) },
        { label: `Credit (${cur.baseCode})`, value: fmt2(credit) },
        { label: "Net balance", value: <DrCr value={round2(debit - credit)} />, strong: true },
      ];
    },
    [lcy, t.plural, cur.baseCode],
  );

  const editLine = (r: PartyRow): PartyLine => ({
    key: newKey(),
    id: r.id,
    party_id: r.party_id,
    party_label: partyLabel({ code: r.party_code, name: r.party_name }),
    doc_type: r.doc_type,
    doc_no: r.doc_no,
    external_ref_no: r.external_ref_no,
    description: r.description,
    currency_id: r.currency_id && !cur.byId(r.currency_id)?.is_base ? r.currency_id : "",
    rate: String(r.exchange_rate || 1),
    amount: String(round2(r.debit || r.credit) || ""),
  });

  const close = (saved: boolean) => {
    setView({ mode: "list" });
    if (saved) setReloadKey((k) => k + 1);
  };

  return (
    <Ctx.Provider value={{ partyType, cur }}>
      {view.mode === "list" ? (
        <ObList<PartyRow>
          title={t.title}
          subtitle={t.subtitle}
          icon={t.icon}
          noun={t.noun}
          apiBase={apiBase}
          columns={listColumns}
          mapRow={mapRow}
          searchText={searchText}
          totals={totals}
          reloadKey={reloadKey}
          note={
            <>
              Posting writes each line to the {partyType === "customer" ? "receivable" : "payable"} account against the Opening Balance Equity account, and opens the
              document on the {partyType}&apos;s ledger so later {partyType === "customer" ? "receipts" : "payments"} can be applied to it.
            </>
          }
          onAdd={() => setView({ mode: "new" })}
          onEdit={(row) => setView({ mode: "edit", row })}
        />
      ) : (
        <ObEntry<PartyLine>
          title={view.mode === "edit" ? `Edit ${t.party} Opening Balance` : `New ${t.title}`}
          subtitle={t.subtitle}
          icon={t.icon}
          noun={t.noun}
          apiBase={apiBase}
          editLine={view.mode === "edit" ? editLine(view.row) : null}
          editDate={view.mode === "edit" ? view.row.posting_date : undefined}
          editLabel={view.mode === "edit" ? view.row.doc_no || view.row.party_name : undefined}
          AddControls={AddParties}
          Pickers={PartyPickers}
          columns={entryColumns}
          problem={problem}
          toPayload={toPayload}
          summary={summary}
          minWidth={1280}
          emptyText={`Use "Add ${t.plural}" to choose the ${t.plural.toLowerCase()} with open balances.`}
          sideNote={
            <ul className="list-disc space-y-1.5 pl-4">
              <li>
                {partyType === "customer"
                  ? "Invoices, debit notes and refunds are debits (the customer owes you); credit notes and payments are credits."
                  : "Invoices and refunds are credits (you owe the supplier); credit notes, debit notes and payments are debits."}
              </li>
              <li>Enter the amount still open, in the document currency.</li>
              <li>The offset goes to the Opening Balance Equity account set in Global Finance Setup.</li>
            </ul>
          }
          onClose={close}
        />
      )}
    </Ctx.Provider>
  );
}
