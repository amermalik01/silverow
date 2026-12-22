// app/components/setup/opening-balances/stock/StockOpeningBalances.tsx
// Stock opening balances: quantity and cost of each item per warehouse / location / batch at
// go-live. Listing + entry screen (shared opening balance pattern).

"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";

import ItemLookupModal, { type ItemLookupRecord } from "@/app/components/shared/modals/ItemLookupModal";

import ObList, { statusTotals, type ObColumn, type ObRow, type ObTotal } from "../shared/ObList";
import ObEntry, { type AddControlsProps, type EntryColumn, type ObLine, type PickerProps, type SummaryItem } from "../shared/ObEntry";
import { btnGhost, btnOutline, btnPrimary, card, fmt2, fmtQty, inputCls, labelCls, newKey, NumberInput, PickerButton, round2, showDate, toNum, useCurrencies } from "../shared/ob-ui";

const API = "/api/finance/opening-balances/stock";
const NOUN = "stock opening balance";
const TITLE = "Stock Opening Balances";
const SUBTITLE = "Quantity and cost of each item in stock at go-live.";
const ICON = "tabler:packages";

type Warehouse = { id: string; name: string; code?: string };
type Location = { id: string; title: string; warehouse_id: string };

type StockRow = ObRow & {
  posting_date: string;
  item_id: string;
  item_no: string;
  item_description: string;
  uom: string;
  production_date: string;
  date_received: string;
  use_by_date: string;
  consignment_no: string;
  ref_no: string;
  batch_no: string;
  warehouse_id: string;
  warehouse_code: string;
  warehouse_name: string;
  location_id: string;
  location_name: string;
  quantity: number;
  unit_price: number;
  amount: number;
};

type StockLine = ObLine & {
  item_id: string;
  item_no: string;
  item_description: string;
  uom: string;
  warehouse_id: string;
  location_id: string;
  batch_no: string;
  use_by_date: string;
  production_date: string;
  date_received: string;
  consignment_no: string;
  ref_no: string;
  quantity: string;
  unit_price: string;
};

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const n = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const mapRow = (r: Record<string, unknown>): StockRow => ({
  id: s(r.id),
  status: r.status === "Posted" || r.posted === true ? "Posted" : "Open",
  general_ledger_document_no: (r.general_ledger_document_no as string | null) ?? null,
  posting_date: s(r.posting_date).slice(0, 10),
  item_id: s(r.item_id),
  item_no: s(r.item_no),
  item_description: s(r.item_description),
  uom: s(r.uom),
  production_date: s(r.production_date).slice(0, 10),
  date_received: s(r.date_received).slice(0, 10),
  use_by_date: s(r.use_by_date).slice(0, 10),
  consignment_no: s(r.consignment_no),
  ref_no: s(r.ref_no),
  batch_no: s(r.batch_no),
  warehouse_id: s(r.warehouse_id),
  warehouse_code: s(r.warehouse_code),
  warehouse_name: s(r.warehouse_name),
  location_id: s(r.location_id),
  location_name: s(r.location_name),
  quantity: n(r.quantity),
  unit_price: n(r.unit_price),
  amount: n(r.amount),
});

const searchText = (r: StockRow) => `${r.item_no} ${r.item_description} ${r.warehouse_name} ${r.location_name} ${r.batch_no} ${r.ref_no} ${r.general_ledger_document_no ?? ""}`;

function checkPostTogether(rows: StockRow[]): string | null {
  return new Set(rows.map((r) => r.posting_date)).size > 1 ? "Lines posted together must have the same posting date." : null;
}

const lineValue = (l: StockLine) => round2(toNum(l.quantity) * toNum(l.unit_price));

/* ------------------------------------------------------------------ warehouses */

const Ctx = createContext<{ warehouses: Warehouse[]; locations: Location[] }>({ warehouses: [], locations: [] });

function asList<T>(json: unknown): T[] {
  if (Array.isArray(json)) return json as T[];
  const data = (json as { data?: unknown } | null)?.data;
  return Array.isArray(data) ? (data as T[]) : [];
}

function useWarehouses() {
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/api/inventory/warehouses").then((r) => (r.ok ? r.json() : [])),
      fetch("/api/inventory/warehouse-locations").then((r) => (r.ok ? r.json() : [])),
    ])
      .then(([w, l]) => {
        if (cancelled) return;
        setWarehouses(asList<Warehouse>(w));
        setLocations(asList<Location>(l));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return { warehouses, locations };
}

function lineForItem(item: ItemLookupRecord, warehouseId: string): StockLine {
  const extra = item as ItemLookupRecord & { base_uom_name?: string; uom?: string };
  return {
    key: newKey(),
    item_id: item.id,
    item_no: item.item_code || "",
    item_description: item.description || item.name || "",
    uom: extra.base_uom_name || extra.uom || "",
    warehouse_id: warehouseId,
    location_id: "",
    batch_no: "",
    use_by_date: "",
    production_date: "",
    date_received: "",
    consignment_no: "",
    ref_no: "",
    quantity: "",
    unit_price: item.standard_cost ? String(round2(Number(item.standard_cost))) : "",
  };
}

function AddItems({ add, disabled }: AddControlsProps<StockLine>) {
  const { warehouses } = useContext(Ctx);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} disabled={disabled} className={btnOutline}>
        <Icon icon="tabler:package-import" className="h-4 w-4" />
        Add Items
      </button>
      {open && (
        <ItemLookupModal
          open
          multiple
          onClose={() => setOpen(false)}
          onSelectMultiple={(items: ItemLookupRecord[]) => {
            add(items.map((i) => lineForItem(i, warehouses.length === 1 ? warehouses[0].id : "")));
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** More lot details for one line (production / received dates, consignment and reference). */
function DetailsModal({ line, close, update }: { line: StockLine; close: () => void; update: (patch: Partial<StockLine>) => void }) {
  const [draft, setDraft] = useState({
    production_date: line.production_date,
    date_received: line.date_received,
    consignment_no: line.consignment_no,
    ref_no: line.ref_no,
  });
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true">
      <div className={`${card} w-full max-w-lg p-5`}>
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Lot Details</h3>
            <p className="text-xs text-slate-500">
              {line.item_no} {line.item_description}
            </p>
          </div>
          <button type="button" onClick={close} aria-label="Close" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <Icon icon="tabler:x" className="h-5 w-5" />
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls}>Production Date</label>
            <input type="date" value={draft.production_date} onChange={(e) => setDraft({ ...draft, production_date: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Date Received</label>
            <input type="date" value={draft.date_received} onChange={(e) => setDraft({ ...draft, date_received: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Consignment No.</label>
            <input value={draft.consignment_no} maxLength={50} onChange={(e) => setDraft({ ...draft, consignment_no: e.target.value })} className={inputCls} />
          </div>
          <div>
            <label className={labelCls}>Reference No.</label>
            <input value={draft.ref_no} maxLength={50} onChange={(e) => setDraft({ ...draft, ref_no: e.target.value })} className={inputCls} />
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={close} className={btnGhost}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              update(draft);
              close();
            }}
            className={btnPrimary}
          >
            <Icon icon="tabler:check" className="h-4.5 w-4.5" />
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}

function StockPickers({ picker, lines, close, update }: PickerProps<StockLine>) {
  if (!picker) return null;
  const line = lines.find((l) => l.key === picker.key);
  if (!line) return null;
  if (picker.kind === "details") {
    return <DetailsModal line={line} close={close} update={(patch) => update(picker.key, patch)} />;
  }
  if (picker.kind === "item") {
    return (
      <ItemLookupModal
        open
        onClose={close}
        onSelect={(item: ItemLookupRecord) => {
          const fresh = lineForItem(item, line.warehouse_id);
          update(picker.key, {
            item_id: fresh.item_id,
            item_no: fresh.item_no,
            item_description: fresh.item_description,
            uom: fresh.uom,
            unit_price: line.unit_price || fresh.unit_price,
          });
          close();
        }}
      />
    );
  }
  return null;
}

/* ------------------------------------------------------------------ component */

export default function StockOpeningBalances() {
  const cur = useCurrencies();
  const wh = useWarehouses();
  const [view, setView] = useState<{ mode: "list" } | { mode: "new" } | { mode: "edit"; row: StockRow }>({ mode: "list" });
  const [reloadKey, setReloadKey] = useState(0);
  const base = cur.baseCode || "base";

  const listColumns = useMemo<ObColumn<StockRow>[]>(
    () => [
      { label: "Posting Date", className: "whitespace-nowrap", render: (r) => showDate(r.posting_date) },
      {
        label: "Item",
        render: (r) => (
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900 dark:text-white">{r.item_description}</p>
            <p className="text-xs text-slate-500">{r.item_no}</p>
          </div>
        ),
      },
      {
        label: "Warehouse",
        render: (r) => (
          <div className="min-w-0">
            <p className="truncate">{r.warehouse_name}</p>
            {r.location_name && <p className="text-xs text-slate-500">{r.location_name}</p>}
          </div>
        ),
      },
      {
        label: "Batch",
        render: (r) =>
          r.batch_no || r.use_by_date ? (
            <div>
              <p>{r.batch_no || "—"}</p>
              {r.use_by_date && <p className="text-xs text-slate-500">Use by {showDate(r.use_by_date)}</p>}
            </div>
          ) : (
            <span className="text-slate-400">—</span>
          ),
      },
      { label: "Quantity", align: "right", render: (r) => `${fmtQty(r.quantity)}${r.uom ? ` ${r.uom}` : ""}` },
      { label: "Unit Cost", align: "right", render: (r) => fmt2(r.unit_price) },
      { label: `Value (${base})`, align: "right", render: (r) => <span className="font-semibold text-slate-900 dark:text-white">{fmt2(r.amount)}</span> },
    ],
    [base],
  );

  const totals = useCallback(
    (rows: StockRow[]): ObTotal[] => [
      ...statusTotals(rows),
      { label: "Items", value: new Set(rows.map((r) => r.item_id)).size.toLocaleString("en-GB"), icon: "tabler:package" },
      {
        label: `Stock Value (${base})`,
        value: fmt2(round2(rows.reduce((t, r) => t + r.amount, 0))),
        icon: "tabler:coins",
        aside: { text: `${fmtQty(rows.reduce((t, r) => t + r.quantity, 0))} units` },
      },
    ],
    [base],
  );

  const entryColumns = useMemo<EntryColumn<StockLine>[]>(
    () => [
      {
        label: "Item",
        className: "w-[20%]",
        cell: (l, api) => (
          <PickerButton
            label={l.item_no ? `${l.item_no} – ${l.item_description}` : ""}
            placeholder="Select item"
            onClick={() => api.openPicker("item")}
            disabled={api.readOnly}
            invalid={api.problem === "Choose the item"}
          />
        ),
      },
      {
        label: "Warehouse",
        className: "w-40",
        cell: (l, api) => (
          <select
            value={l.warehouse_id}
            onChange={(e) => api.update({ warehouse_id: e.target.value, location_id: "" })}
            disabled={api.readOnly}
            className={`${inputCls} px-2 ${api.problem === "Choose the warehouse" ? "border-rose-400" : ""}`}
          >
            <option value="">Select</option>
            {wh.warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code ? `${w.code} – ${w.name}` : w.name}
              </option>
            ))}
          </select>
        ),
      },
      {
        label: "Location",
        className: "w-36",
        cell: (l, api) => {
          const options = wh.locations.filter((x) => x.warehouse_id === l.warehouse_id);
          return (
            <select
              value={l.location_id}
              onChange={(e) => api.update({ location_id: e.target.value })}
              disabled={api.readOnly || !l.warehouse_id || !options.length}
              className={`${inputCls} px-2`}
            >
              <option value="">{options.length ? "Any" : "—"}</option>
              {options.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          );
        },
      },
      {
        label: "Batch No.",
        className: "w-32",
        cell: (l, api) => <input value={l.batch_no} onChange={(e) => api.update({ batch_no: e.target.value })} disabled={api.readOnly} maxLength={50} className={inputCls} />,
      },
      {
        label: "Use-by Date",
        className: "w-40",
        cell: (l, api) => <input type="date" value={l.use_by_date} onChange={(e) => api.update({ use_by_date: e.target.value })} disabled={api.readOnly} className={inputCls} />,
      },
      {
        label: "Quantity",
        className: "w-32",
        align: "right",
        cell: (l, api) => (
          <div>
            <NumberInput value={l.quantity} onChange={(v) => api.update({ quantity: v })} disabled={api.readOnly} invalid={api.problem === "Enter the quantity"} placeholder="0" />
            {l.uom && <p className="mt-0.5 text-right text-[11px] text-slate-500">{l.uom}</p>}
          </div>
        ),
      },
      {
        label: "Unit Cost",
        className: "w-32",
        align: "right",
        cell: (l, api) => <NumberInput value={l.unit_price} onChange={(v) => api.update({ unit_price: v })} disabled={api.readOnly} />,
      },
      {
        label: `Value (${base})`,
        className: "w-36",
        align: "right",
        cell: (l) => (
          <p className="flex h-10 items-center justify-end rounded-lg bg-emerald-50/70 px-3 text-sm font-semibold tabular-nums text-slate-900 dark:bg-emerald-950/30 dark:text-white">
            {fmt2(lineValue(l))}
          </p>
        ),
      },
      {
        label: "Details",
        className: "w-20",
        align: "center",
        cell: (l, api) => {
          const filled = [l.production_date, l.date_received, l.consignment_no, l.ref_no].filter(Boolean).length;
          return (
            <button
              type="button"
              onClick={() => api.openPicker("details")}
              disabled={api.readOnly && !filled}
              title="Production / received dates, consignment and reference"
              className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-emerald-700 transition hover:bg-emerald-50 disabled:opacity-40 dark:text-emerald-400 dark:hover:bg-emerald-950/40"
            >
              <Icon icon="tabler:list-details" className="h-5 w-5" />
              {filled > 0 && (
                <span className="absolute right-0.5 top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">
                  {filled}
                </span>
              )}
            </button>
          );
        },
      },
    ],
    [wh, base],
  );

  const problem = useCallback((l: StockLine) => {
    if (!l.item_id) return "Choose the item";
    if (!l.warehouse_id) return "Choose the warehouse";
    if (toNum(l.quantity) <= 0) return "Enter the quantity";
    if (toNum(l.unit_price) < 0) return "The unit cost can't be negative";
    return null;
  }, []);

  const toPayload = useCallback(
    (l: StockLine, postingDate: string) => {
      const w = wh.warehouses.find((x) => x.id === l.warehouse_id);
      const loc = wh.locations.find((x) => x.id === l.location_id);
      return {
        posting_date: postingDate,
        item_id: l.item_id,
        item_no: l.item_no,
        item_description: l.item_description,
        uom: l.uom || null,
        warehouse_id: l.warehouse_id,
        warehouse_code: w?.code || null,
        warehouse_name: w?.name || l.warehouse_id,
        location_id: l.location_id || null,
        location_name: loc?.title || null,
        batch_no: l.batch_no.trim() || null,
        use_by_date: l.use_by_date || null,
        production_date: l.production_date || null,
        date_received: l.date_received || null,
        consignment_no: l.consignment_no.trim() || null,
        ref_no: l.ref_no.trim() || null,
        quantity: toNum(l.quantity),
        unit_price: toNum(l.unit_price),
      };
    },
    [wh],
  );

  const summary = useCallback(
    (lines: StockLine[]): SummaryItem[] => [
      { label: "Lines", value: lines.length },
      { label: "Items", value: new Set(lines.map((l) => l.item_id).filter(Boolean)).size },
      { label: "Total quantity", value: fmtQty(lines.reduce((t, l) => t + toNum(l.quantity), 0)) },
      { label: `Stock value (${base})`, value: fmt2(round2(lines.reduce((t, l) => t + lineValue(l), 0))), strong: true },
    ],
    [base],
  );

  const editLine = (r: StockRow): StockLine => ({
    key: newKey(),
    id: r.id,
    item_id: r.item_id,
    item_no: r.item_no,
    item_description: r.item_description,
    uom: r.uom,
    warehouse_id: r.warehouse_id,
    location_id: r.location_id,
    batch_no: r.batch_no,
    use_by_date: r.use_by_date,
    production_date: r.production_date,
    date_received: r.date_received,
    consignment_no: r.consignment_no,
    ref_no: r.ref_no,
    quantity: r.quantity ? String(r.quantity) : "",
    unit_price: String(r.unit_price),
  });

  const close = (saved: boolean) => {
    setView({ mode: "list" });
    if (saved) setReloadKey((k) => k + 1);
  };

  return (
    <Ctx.Provider value={wh}>
      {view.mode === "list" ? (
        <ObList<StockRow>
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
          note="Posting puts the quantities into stock and posts their total value to the stock account against the Opening Balance Equity account (both set in Global Finance Setup). Lines posted together must have the same posting date."
          onAdd={() => setView({ mode: "new" })}
          onEdit={(row) => setView({ mode: "edit", row })}
        />
      ) : (
        <ObEntry<StockLine>
          title={view.mode === "edit" ? "Edit Stock Opening Balance" : `New ${TITLE}`}
          subtitle={SUBTITLE}
          icon={ICON}
          noun={NOUN}
          apiBase={API}
          editLine={view.mode === "edit" ? editLine(view.row) : null}
          editDate={view.mode === "edit" ? view.row.posting_date : undefined}
          editLabel={view.mode === "edit" ? view.row.item_no : undefined}
          AddControls={AddItems}
          Pickers={StockPickers}
          columns={entryColumns}
          problem={problem}
          toPayload={toPayload}
          summary={summary}
          minWidth={1350}
          emptyText='Use "Add Items" to choose the items in stock.'
          sideNote={
            <ul className="list-disc space-y-1.5 pl-4">
              <li>Enter one line per item, warehouse, location and batch.</li>
              <li>The unit cost is in the base currency and becomes the item&apos;s opening cost.</li>
              <li>Use Details for production / received dates, consignment and reference numbers.</li>
            </ul>
          }
          onClose={close}
        />
      )}
    </Ctx.Provider>
  );
}
