// app/components/reports/fixed-assets/faReportTables.ts
// Turns the Fixed Asset report rows into one table layout used three ways:
// on screen (results pop-up), in the Excel file and in the PDF.

import {
  FA_DISPOSAL_TYPE_LABELS,
  FA_METHOD_LABELS,
  FA_REVALUATION_METHOD_LABELS,
  FA_STATUS_LABELS,
  type FaDisposalType,
  type FaAssetStatus,
  type FaDepreciationMethod,
  type FaRevaluationMethod,
} from "@/types/fixed-asset";

export type FaReportType = "depreciation" | "movement" | "disposal" | "transfer" | "summary" | "revaluation";
export type SummaryGroup = "category" | "location" | "status";

export type CellFormat = "text" | "money" | "int" | "date";
export type TableRowKind = "row" | "group" | "subtotal" | "grand";
export type TableRow = { kind: TableRowKind; cells: (string | number | null)[]; assetId?: string };
export type TableDef = { headers: string[]; formats: CellFormat[]; widths: number[]; rows: TableRow[]; minWidth: number };

/* ------------------------------------------------------------------ API rows */

export type DepreciationRow = {
  id: string;
  asset_no: string;
  name: string;
  category_name: string;
  location_name: string | null;
  status: FaAssetStatus;
  depreciation_method: FaDepreciationMethod;
  useful_life_years: number;
  disposed_on: string | null;
  cost: number;
  residual: number;
  opening_accum: number;
  opening_nbv: number;
  charge: number;
  months: number;
  closing_accum: number;
  closing_nbv: number;
  last_run: string | null;
};

export type MovementRow = {
  category_id: string;
  category_name: string;
  count_start: number;
  count_added: number;
  count_disposed: number;
  count_end: number;
  cost_start: number;
  cost_added: number;
  /** Net revaluations posted in the period. */
  cost_reval: number;
  cost_disposed: number;
  cost_end: number;
  acc_start: number;
  acc_charge: number;
  acc_added: number;
  acc_disposed: number;
  acc_end: number;
  nbv_start: number;
  nbv_end: number;
};

export type DisposalRow = {
  id: string;
  disposal_no: string;
  disposal_date: string;
  asset_id: string;
  asset_no: string;
  asset_name: string;
  category_name: string;
  location_name: string | null;
  disposal_type: FaDisposalType;
  disposal_to: string | null;
  cost: number;
  accumulated: number;
  book_value: number;
  proceeds: number;
  gain_loss: number;
  journal_entry_no: string | null;
};

export type TransferRow = {
  id: string;
  transfer_no: string;
  transfer_date: string;
  asset_id: string;
  asset_no: string;
  asset_name: string;
  category_name: string;
  from_location: string | null;
  to_location: string | null;
  from_department: string | null;
  to_department: string | null;
  from_custodian: string | null;
  to_custodian: string | null;
  reason: string;
  book_value: number;
  status: "COMPLETED" | "CANCELLED";
  created_by_name: string | null;
};

export type SummaryRow = {
  id: string;
  asset_no: string;
  name: string;
  status: FaAssetStatus;
  disposed_on: string | null;
  category_name: string;
  location_name: string;
  purchase_date: string;
  cost: number;
  accumulated: number;
  nbv: number;
};

export type RevaluationRow = {
  id: string;
  revaluation_id: string;
  revaluation_no: string;
  revaluation_date: string;
  method: FaRevaluationMethod;
  asset_id: string;
  asset_no: string;
  asset_name: string;
  category_name: string;
  location_name: string | null;
  cost: number;
  accumulated: number;
  book_value: number;
  revalued_value: number;
  change_amount: number;
  change_percent: number;
  to_surplus: number;
  from_surplus: number;
  to_pl: number;
  pl_reversed: number;
  months_remaining: number | null;
  surplus_account: string | null;
  journal_entry_no: string | null;
  remarks: string | null;
};

export type ReportData =
  | { type: "depreciation"; rows: DepreciationRow[] }
  | { type: "movement"; rows: MovementRow[] }
  | { type: "disposal"; rows: DisposalRow[] }
  | { type: "transfer"; rows: TransferRow[] }
  | { type: "summary"; rows: SummaryRow[] }
  | { type: "revaluation"; rows: RevaluationRow[] };

/* ------------------------------------------------------------------ helpers */

const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T,>(rows: T[], pick: (r: T) => number) => r2(rows.reduce((s, r) => s + (Number(pick(r)) || 0), 0));
const fmtDateShort = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};
const fromTo = (a: string | null, b: string | null) => ((a ?? "") === (b ?? "") ? a || "—" : `${a || "—"} → ${b || "—"}`);

function groupBy<T>(rows: T[], key: (r: T) => string): [string, T[]][] {
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r) || "—";
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  return [...map.entries()];
}

/* ------------------------------------------------------------------ tables */

export function buildTable(data: ReportData, opts: { group: SummaryGroup; detail: boolean }): TableDef {
  switch (data.type) {
    case "depreciation": {
      const headers = ["Asset No.", "Asset Name", "Location", "Method", "Life (Yrs)", "Cost", "Opening Accum.", "Opening NBV", "Depreciation", "Months", "Closing Accum.", "Closing NBV", "Last Run"];
      const formats: CellFormat[] = ["text", "text", "text", "text", "int", "money", "money", "money", "money", "int", "money", "money", "date"];
      const rows: TableRow[] = [];
      const money = (list: DepreciationRow[]) => [
        sum(list, (r) => r.cost),
        sum(list, (r) => r.opening_accum),
        sum(list, (r) => r.opening_nbv),
        sum(list, (r) => r.charge),
        null,
        sum(list, (r) => r.closing_accum),
        sum(list, (r) => r.closing_nbv),
        "",
      ];
      for (const [category, list] of groupBy(data.rows, (r) => r.category_name)) {
        rows.push({ kind: "group", cells: [`${category} · ${list.length} ${list.length === 1 ? "asset" : "assets"}`] });
        for (const r of list) {
          rows.push({
            kind: "row",
            assetId: r.id,
            cells: [r.asset_no, r.name, r.location_name ?? "—", FA_METHOD_LABELS[r.depreciation_method], r.useful_life_years, r.cost, r.opening_accum, r.opening_nbv, r.charge, r.months, r.closing_accum, r.closing_nbv, r.last_run],
          });
        }
        rows.push({ kind: "subtotal", cells: [`${category} Total`, "", "", "", null, ...money(list)] });
      }
      rows.push({ kind: "grand", cells: ["Grand Total", "", "", "", null, ...money(data.rows)] });
      return { headers, formats, widths: [0.9, 1.8, 1, 1, 0.6, 1, 1, 1, 1, 0.6, 1, 1, 0.9], rows, minWidth: 1350 };
    }

    case "movement": {
      const broughtIn = data.rows.some((r) => r.acc_added !== 0);
      const revalued = data.rows.some((r) => (r.cost_reval ?? 0) !== 0);
      const headers = [
        "Category",
        "Assets",
        "Cost B/F",
        "Additions",
        ...(revalued ? ["Revaluation"] : []),
        "Disposals",
        "Cost C/F",
        "Accum. B/F",
        "Charge",
        ...(broughtIn ? ["Brought In"] : []),
        "On Disposals",
        "Accum. C/F",
        "NBV B/F",
        "NBV C/F",
      ];
      const formats: CellFormat[] = [
        "text",
        "int",
        "money",
        "money",
        ...(revalued ? (["money"] as CellFormat[]) : []),
        "money",
        "money",
        "money",
        "money",
        ...(broughtIn ? (["money"] as CellFormat[]) : []),
        "money",
        "money",
        "money",
        "money",
      ];
      const line = (label: string, list: MovementRow[], kind: TableRowKind): TableRow => ({
        kind,
        cells: [
          label,
          list.reduce((s, r) => s + r.count_end, 0),
          sum(list, (r) => r.cost_start),
          sum(list, (r) => r.cost_added),
          ...(revalued ? [sum(list, (r) => r.cost_reval ?? 0)] : []),
          -sum(list, (r) => r.cost_disposed),
          sum(list, (r) => r.cost_end),
          sum(list, (r) => r.acc_start),
          sum(list, (r) => r.acc_charge),
          ...(broughtIn ? [sum(list, (r) => r.acc_added)] : []),
          -sum(list, (r) => r.acc_disposed),
          sum(list, (r) => r.acc_end),
          sum(list, (r) => r.nbv_start),
          sum(list, (r) => r.nbv_end),
        ],
      });
      const rows = data.rows.map((r) => line(r.category_name, [r], "row"));
      rows.push(line("Total", data.rows, "grand"));
      return { headers, formats, widths: [1.6, 0.6, ...headers.slice(2).map(() => 1)], rows, minWidth: 1250 };
    }

    case "disposal": {
      const headers = ["Disposal No.", "Date", "Asset No.", "Asset Name", "Category", "Type", "Disposed To", "Cost", "Accum. Dep.", "Book Value", "Proceeds", "Gain / (Loss)", "Journal"];
      const formats: CellFormat[] = ["text", "date", "text", "text", "text", "text", "text", "money", "money", "money", "money", "money", "text"];
      const rows: TableRow[] = data.rows.map((r) => ({
        kind: "row",
        assetId: r.asset_id,
        cells: [r.disposal_no, r.disposal_date, r.asset_no, r.asset_name, r.category_name, FA_DISPOSAL_TYPE_LABELS[r.disposal_type] ?? r.disposal_type, r.disposal_to ?? "—", r.cost, r.accumulated, r.book_value, r.proceeds, r.gain_loss, r.journal_entry_no ?? "—"],
      }));
      rows.push({
        kind: "grand",
        cells: ["Total", "", "", "", "", "", "", sum(data.rows, (r) => r.cost), sum(data.rows, (r) => r.accumulated), sum(data.rows, (r) => r.book_value), sum(data.rows, (r) => r.proceeds), sum(data.rows, (r) => r.gain_loss), ""],
      });
      return { headers, formats, widths: [0.9, 0.8, 0.9, 1.6, 1.1, 0.8, 1.2, 1, 1, 1, 1, 1, 0.9], rows, minWidth: 1350 };
    }

    case "revaluation": {
      const headers = ["Reference", "Date", "Asset No.", "Asset Name", "Category", "Method", "Book Value", "Revalued Value", "Change", "Change %", "To Surplus", "From Surplus", "To P&L", "P&L Reversed", "Journal"];
      const formats: CellFormat[] = ["text", "date", "text", "text", "text", "text", "money", "money", "money", "text", "money", "money", "money", "money", "text"];
      const totals = (list: RevaluationRow[]) => [
        sum(list, (r) => r.book_value),
        sum(list, (r) => r.revalued_value),
        sum(list, (r) => r.change_amount),
        (() => {
          const b = sum(list, (r) => r.book_value);
          return b ? `${((sum(list, (r) => r.change_amount) / b) * 100).toFixed(2)}%` : "";
        })(),
        sum(list, (r) => r.to_surplus),
        sum(list, (r) => r.from_surplus),
        sum(list, (r) => r.to_pl),
        sum(list, (r) => r.pl_reversed),
        "",
      ];
      const rows: TableRow[] = [];
      for (const [ref, list] of groupBy(data.rows, (r) => r.revaluation_no)) {
        const first = list[0];
        rows.push({ kind: "group", cells: [`${ref} · ${fmtDateShort(first.revaluation_date)} · ${list.length} ${list.length === 1 ? "asset" : "assets"}${first.remarks ? ` · ${first.remarks}` : ""}`] });
        for (const r of list) {
          rows.push({
            kind: "row",
            assetId: r.asset_id,
            cells: [
              r.revaluation_no,
              r.revaluation_date,
              r.asset_no,
              r.asset_name,
              r.category_name,
              FA_REVALUATION_METHOD_LABELS[r.method] ?? r.method,
              r.book_value,
              r.revalued_value,
              r.change_amount,
              `${r.change_percent.toFixed(2)}%`,
              r.to_surplus,
              r.from_surplus,
              r.to_pl,
              r.pl_reversed,
              r.journal_entry_no ?? "—",
            ],
          });
        }
        rows.push({ kind: "subtotal", cells: [`${ref} Total`, "", "", "", "", "", ...totals(list)] });
      }
      rows.push({ kind: "grand", cells: ["Grand Total", "", "", "", "", "", ...totals(data.rows)] });
      return { headers, formats, widths: [0.9, 0.8, 0.9, 1.6, 1.1, 1, 1, 1, 1, 0.7, 1, 1, 0.9, 0.9, 0.9], rows, minWidth: 1500 };
    }

    case "transfer": {
      const headers = ["Transfer No.", "Date", "Asset No.", "Asset Name", "Category", "Location", "Department", "Custodian", "Reason", "By", "Status"];
      const formats: CellFormat[] = ["text", "date", "text", "text", "text", "text", "text", "text", "text", "text", "text"];
      const rows: TableRow[] = data.rows.map((r) => ({
        kind: "row",
        assetId: r.asset_id,
        cells: [
          r.transfer_no,
          r.transfer_date,
          r.asset_no,
          r.asset_name,
          r.category_name,
          fromTo(r.from_location, r.to_location),
          fromTo(r.from_department, r.to_department),
          fromTo(r.from_custodian, r.to_custodian),
          r.reason,
          r.created_by_name ?? "—",
          r.status === "COMPLETED" ? "Completed" : "Cancelled",
        ],
      }));
      return { headers, formats, widths: [0.9, 0.8, 0.9, 1.5, 1, 1.6, 1.6, 1.6, 1.6, 0.9, 0.8], rows, minWidth: 1400 };
    }

    default: {
      const keyOf = (r: SummaryRow) =>
        opts.group === "category" ? r.category_name : opts.group === "location" ? r.location_name : (FA_STATUS_LABELS[r.status] ?? r.status);
      const groups = groupBy(data.rows, keyOf).sort(([a], [b]) => a.localeCompare(b));
      const totalNbv = sum(data.rows, (r) => r.nbv);
      const groupLabel = opts.group === "category" ? "Category" : opts.group === "location" ? "Location" : "Status";

      if (!opts.detail) {
        const headers = [groupLabel, "Assets", "Cost", "Accum. Depreciation", "Net Book Value", "% of NBV"];
        const formats: CellFormat[] = ["text", "int", "money", "money", "money", "text"];
        const pct = (v: number) => (totalNbv ? `${((v / totalNbv) * 100).toFixed(1)}%` : "0.0%");
        const rows: TableRow[] = groups.map(([label, list]) => {
          const nbv = sum(list, (r) => r.nbv);
          return { kind: "row", cells: [label, list.length, sum(list, (r) => r.cost), sum(list, (r) => r.accumulated), nbv, pct(nbv)] };
        });
        rows.push({ kind: "grand", cells: ["Total", data.rows.length, sum(data.rows, (r) => r.cost), sum(data.rows, (r) => r.accumulated), totalNbv, totalNbv ? "100.0%" : "0.0%"] });
        return { headers, formats, widths: [2, 0.7, 1.2, 1.2, 1.2, 0.8], rows, minWidth: 800 };
      }

      const other = opts.group === "location" ? "Category" : "Location";
      const headers = ["Asset No.", "Asset Name", other, "Purchase Date", "Status", "Cost", "Accum. Depreciation", "Net Book Value"];
      const formats: CellFormat[] = ["text", "text", "text", "date", "text", "money", "money", "money"];
      const rows: TableRow[] = [];
      for (const [label, list] of groups) {
        rows.push({ kind: "group", cells: [`${label} · ${list.length} ${list.length === 1 ? "asset" : "assets"}`] });
        for (const r of list) {
          rows.push({
            kind: "row",
            assetId: r.id,
            cells: [r.asset_no, r.name, opts.group === "location" ? r.category_name : r.location_name, r.purchase_date, FA_STATUS_LABELS[r.status] ?? r.status, r.cost, r.accumulated, r.nbv],
          });
        }
        rows.push({ kind: "subtotal", cells: [`${label} Total`, "", "", "", "", sum(list, (r) => r.cost), sum(list, (r) => r.accumulated), sum(list, (r) => r.nbv)] });
      }
      rows.push({ kind: "grand", cells: ["Grand Total", "", "", "", "", sum(data.rows, (r) => r.cost), sum(data.rows, (r) => r.accumulated), totalNbv] });
      return { headers, formats, widths: [0.9, 2, 1.2, 0.9, 1, 1.1, 1.1, 1.1], rows, minWidth: 1100 };
    }
  }
}

/* ------------------------------------------------------------------ KPI figures */

export function reportKpis(data: ReportData, money: (n: number) => string): { label: string; value: string; icon: string; aside?: { text: string; hint?: string; tone?: "neutral" | "warn" | "bad" | "good" } }[] {
  switch (data.type) {
    case "depreciation":
      return [
        { label: "Assets", value: data.rows.length.toLocaleString("en-GB"), icon: "tabler:building-warehouse" },
        { label: "Cost", value: money(sum(data.rows, (r) => r.cost)), icon: "tabler:coins" },
        { label: "Depreciation in Period", value: money(sum(data.rows, (r) => r.charge)), icon: "tabler:trending-down" },
        { label: "Closing NBV", value: money(sum(data.rows, (r) => r.closing_nbv)), icon: "tabler:scale" },
      ];
    case "movement":
      return [
        { label: "Cost Carried Forward", value: money(sum(data.rows, (r) => r.cost_end)), icon: "tabler:coins" },
        {
          label: "Additions",
          value: money(sum(data.rows, (r) => r.cost_added)),
          icon: "tabler:circle-plus",
          aside: { text: `${data.rows.reduce((s, r) => s + r.count_added, 0)} assets` },
        },
        {
          label: "Disposals",
          value: money(sum(data.rows, (r) => r.cost_disposed)),
          icon: "tabler:trash-x",
          aside: { text: `${data.rows.reduce((s, r) => s + r.count_disposed, 0)} assets` },
        },
        { label: "NBV Carried Forward", value: money(sum(data.rows, (r) => r.nbv_end)), icon: "tabler:scale" },
      ];
    case "disposal": {
      const gl = sum(data.rows, (r) => r.gain_loss);
      return [
        { label: "Disposals", value: data.rows.length.toLocaleString("en-GB"), icon: "tabler:trash-x" },
        { label: "Book Value Disposed", value: money(sum(data.rows, (r) => r.book_value)), icon: "tabler:scale" },
        { label: "Proceeds", value: money(sum(data.rows, (r) => r.proceeds)), icon: "tabler:cash" },
        { label: gl >= 0 ? "Net Gain" : "Net Loss", value: money(Math.abs(gl)), icon: gl >= 0 ? "tabler:trending-up" : "tabler:trending-down", aside: { text: gl >= 0 ? "Gain" : "Loss", tone: gl >= 0 ? "good" : "bad" } },
      ];
    }
    case "revaluation": {
      const change = sum(data.rows, (r) => r.change_amount);
      const toPl = sum(data.rows, (r) => r.to_pl);
      return [
        {
          label: "Assets Revalued",
          value: new Set(data.rows.map((r) => r.asset_id)).size.toLocaleString("en-GB"),
          icon: "tabler:building-warehouse",
          aside: { text: `${new Set(data.rows.map((r) => r.revaluation_id)).size} revaluations` },
        },
        { label: "Book Value", value: money(sum(data.rows, (r) => r.book_value)), icon: "tabler:scale" },
        { label: "Revalued Value", value: money(sum(data.rows, (r) => r.revalued_value)), icon: "tabler:chart-bar" },
        {
          label: change >= 0 ? "Net Surplus" : "Net Deficit",
          value: money(Math.abs(change)),
          icon: change >= 0 ? "tabler:trending-up" : "tabler:trending-down",
          aside: toPl > 0 ? { text: `${money(toPl)} to P&L`, tone: "warn" } : { text: change >= 0 ? "Increase" : "Decrease", tone: change >= 0 ? "good" : "bad" },
        },
      ];
    }
    case "transfer": {
      const done = data.rows.filter((r) => r.status === "COMPLETED");
      return [
        { label: "Transfers", value: done.length.toLocaleString("en-GB"), icon: "tabler:arrows-exchange" },
        { label: "Assets Moved", value: new Set(done.map((r) => r.asset_id)).size.toLocaleString("en-GB"), icon: "tabler:building-warehouse" },
        {
          label: "Location Changes",
          value: done.filter((r) => (r.from_location ?? "") !== (r.to_location ?? "")).length.toLocaleString("en-GB"),
          icon: "tabler:map-pin",
        },
        {
          label: "Cancelled",
          value: (data.rows.length - done.length).toLocaleString("en-GB"),
          icon: "tabler:arrow-back-up",
        },
      ];
    }
    default:
      return [
        { label: "Assets", value: data.rows.length.toLocaleString("en-GB"), icon: "tabler:building-warehouse" },
        { label: "Cost", value: money(sum(data.rows, (r) => r.cost)), icon: "tabler:coins" },
        { label: "Accumulated Depreciation", value: money(sum(data.rows, (r) => r.accumulated)), icon: "tabler:stack-2" },
        { label: "Net Book Value", value: money(sum(data.rows, (r) => r.nbv)), icon: "tabler:scale" },
      ];
  }
}
