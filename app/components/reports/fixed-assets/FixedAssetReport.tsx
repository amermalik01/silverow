// app/components/reports/fixed-assets/FixedAssetReport.tsx
// Reports › Fixed Assets: Depreciation Schedule, Asset Movement, Asset Disposal, Asset Transfer
// and Asset Summary. Filters on the page; results open in a pop-up with PDF / Excel downloads
// (same pattern as the ageing reports).

"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { format, parseISO, startOfDay, startOfYear } from "date-fns";
import * as XLSX from "xlsx";
import { Icon } from "@iconify/react";

import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { ReportResultsModal } from "@/app/components/reports/ReportResultsModal";
import { downloadTablePdf } from "@/lib/reports/pdf-table";
import { ErrorBanner, Field, FilterCard, ReportEmpty, ReportHeroBar, ReportLoading, Segmented, fmtDate, rkCard, rkInput, useCompanyName } from "@/app/components/reports/ReportKit";
import { usePermissions } from "@/lib/hooks/usePermissions";
import { FA_STATUS_LABELS, type FaAssetStatus } from "@/types/fixed-asset";

import { buildTable, reportKpis, type CellFormat, type FaReportType, type ReportData, type SummaryGroup, type TableDef } from "./faReportTables";

export const FA_REPORT_CARDS: { type: FaReportType; title: string; text: string; icon: string; path: string }[] = [
  { type: "depreciation", title: "Depreciation Schedule", text: "Depreciation charged in the period and book values for each asset.", icon: "tabler:calendar-stats", path: "fa_depreciation" },
  { type: "movement", title: "Asset Movement Report", text: "Cost and depreciation brought forward, additions, disposals and carried forward.", icon: "tabler:arrows-right-left", path: "fa_movement" },
  { type: "disposal", title: "Asset Disposal Report", text: "Posted disposals with book value, proceeds and gain or loss.", icon: "tabler:trash", path: "fa_disposal" },
  { type: "transfer", title: "Asset Transfer Report", text: "Transfers between locations, departments and custodians.", icon: "tabler:arrows-exchange", path: "fa_transfer" },
  { type: "summary", title: "Asset Summary", text: "Assets held at the To date by category, location and status.", icon: "tabler:stack-2", path: "fa_summary" },
  { type: "revaluation", title: "Asset Revaluation Report", text: "Posted revaluations with book value, revalued value and the surplus / P&L split.", icon: "tabler:chart-bar", path: "fa_revaluation" },
];

type Lookup = { id: string; name: string };
type Result = ReportData & { from: string; to: string; currencyCode: string };

const fmtNum = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtMoneyCell = (n: number) => (n < 0 ? `(${fmtNum(-n)})` : fmtNum(n));

function formatCell(value: string | number | null, fmt: CellFormat): string {
  if (value === null || value === undefined || value === "") return "";
  if (fmt === "money") return fmtMoneyCell(Number(value));
  if (fmt === "int") return Number(value).toLocaleString("en-GB", { maximumFractionDigits: 2 });
  if (fmt === "date") return fmtDate(String(value));
  return String(value);
}

export default function FixedAssetReport({ slug, initialType }: { slug: string; initialType: FaReportType }) {
  const companyName = useCompanyName();
  const { ready, can } = usePermissions();
  const allowed = !ready || can("rpt_fixed_assets.view");

  const [type, setType] = useState<FaReportType>(initialType);
  const [from, setFrom] = useState<Date | undefined>(startOfYear(new Date()));
  const [to, setTo] = useState<Date | undefined>(startOfDay(new Date()));
  const [categoryId, setCategoryId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [status, setStatus] = useState("");
  const [includeDisposed, setIncludeDisposed] = useState(false);

  const [categories, setCategories] = useState<Lookup[]>([]);
  const [locations, setLocations] = useState<Lookup[]>([]);
  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [group, setGroup] = useState<SummaryGroup>("category");
  const [detail, setDetail] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});

  useEffect(() => {
    let alive = true;
    fetch("/api/reports/fixed-assets", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { categories?: Lookup[]; locations?: Lookup[] } | null) => {
        if (!alive || !d) return;
        setCategories(d.categories ?? []);
        setLocations(d.locations ?? []);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  const card = FA_REPORT_CARDS.find((c) => c.type === type) ?? FA_REPORT_CARDS[0];
  const shownType = result?.type ?? type;
  const shownCard = FA_REPORT_CARDS.find((c) => c.type === shownType) ?? card;

  const money = useMemo(() => {
    let f: Intl.NumberFormat;
    try {
      f = new Intl.NumberFormat("en-GB", { style: "currency", currency: result?.currencyCode || "GBP" });
    } catch {
      f = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return (n: number) => f.format(n || 0);
  }, [result?.currencyCode]);

  const generate = async () => {
    if (!from || !to) {
      setValidationError("Please choose the From and To dates.");
      return;
    }
    if (from > to) {
      setValidationError("The From date must be on or before the To date.");
      return;
    }
    setValidationError(null);
    setLoadError(null);
    try {
      setLoading(true);
      const res = await fetch("/api/reports/fixed-assets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          from: format(from, "yyyy-MM-dd"),
          to: format(to, "yyyy-MM-dd"),
          categoryId: categoryId || null,
          locationId: locationId || null,
          status: status || null,
          includeDisposed,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) throw new Error("You don't have permission to run fixed asset reports. Ask your administrator.");
      if (!res.ok) throw new Error(json.error || "Failed to generate the report.");
      const data = json as Result;
      setResult(data);
      setCollapsed({});
      setResultsOpen(Array.isArray(data.rows) && data.rows.length > 0);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const clear = () => {
    setFrom(startOfYear(new Date()));
    setTo(startOfDay(new Date()));
    setCategoryId("");
    setLocationId("");
    setStatus("");
    setIncludeDisposed(false);
    setResult(null);
    setResultsOpen(false);
    setValidationError(null);
    setLoadError(null);
  };

  const table: TableDef | null = useMemo(() => (result ? buildTable(result, { group, detail }) : null), [result, group, detail]);
  const kpis = useMemo(() => (result ? reportKpis(result, money) : []), [result, money]);
  const hasData = Boolean(result && result.rows.length > 0);

  const periodText = result
    ? shownType === "summary"
      ? `As at ${format(parseISO(result.to), "dd MMM yyyy")}`
      : `${format(parseISO(result.from), "dd MMM yyyy")} – ${format(parseISO(result.to), "dd MMM yyyy")}`
    : "";
  const filterText = [
    categoryId ? categories.find((c) => c.id === categoryId)?.name : null,
    locationId ? locations.find((l) => l.id === locationId)?.name : null,
    status ? FA_STATUS_LABELS[status as FaAssetStatus] : null,
    includeDisposed ? "Incl. disposed" : null,
  ].filter(Boolean);
  const subtitle = [companyName, periodText, ...filterText, result?.currencyCode].filter(Boolean).join(" · ");
  const fileBase = `${shownCard.title.replace(/\s+/g, "_")}_${result ? result.to.replace(/-/g, "") : format(new Date(), "yyyyMMdd")}`;

  const notes: Record<FaReportType, string> = {
    depreciation: "Depreciation posted by depreciation runs with a month ending in the period. Opening and closing values include opening depreciation brought in with each asset.",
    movement: "Cost and accumulated depreciation of assets held at the start of the period, plus additions (purchased in the period), revaluations and disposals (posted in the period).",
    disposal: "Posted disposals in the period. Book value, accumulated depreciation and gain / loss are as they were when each disposal was posted.",
    transfer: "Transfers dated in the period. A location filter shows transfers into or out of that location.",
    summary: "Cost and accumulated depreciation (posted up to the To date) of assets purchased by the To date and not disposed by then. Cost includes revaluations posted by then.",
    revaluation:
      "Revaluations posted in the period. Book values are as they were when each revaluation was posted. Increases go to the revaluation surplus (after reversing earlier revaluation losses); decreases use the asset's surplus first and the rest goes to profit & loss.",
  };

  /* ---------------- exports ---------------- */

  const exportExcel = () => {
    if (!table) return;
    const aoa: (string | number | null)[][] = [[shownCard.title], [subtitle], [], table.headers];
    table.rows.forEach((r) => {
      if (r.kind === "group") aoa.push([String(r.cells[0])]);
      else aoa.push(r.cells.map((c, i) => (table.formats[i] === "date" ? (c ? fmtDate(String(c)) : "") : c)));
    });
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    table.rows.forEach((r, i) => {
      if (r.kind === "group") return;
      table.formats.forEach((f, c) => {
        if (f !== "money") return;
        const ref = XLSX.utils.encode_cell({ r: 4 + i, c });
        if (ws[ref] && typeof ws[ref].v === "number") ws[ref].z = "#,##0.00;(#,##0.00)";
      });
    });
    ws["!cols"] = table.headers.map((h, i) => ({ wch: Math.max(12, Math.round(table.widths[i] * 14), h.length + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, shownCard.title.slice(0, 30));
    XLSX.writeFile(wb, `${fileBase}.xlsx`);
  };

  const exportPdf = async () => {
    if (!table) return;
    try {
      setPdfBusy(true);
      await downloadTablePdf(
        {
          title: shownCard.title,
          subtitle,
          figures: kpis.map((k) => ({ label: k.label, value: k.value })),
          columns: table.headers.map((h, i) => ({
            header: h,
            width: table.widths[i],
            align: table.formats[i] === "money" || table.formats[i] === "int" ? "right" : "left",
          })),
          rows: table.rows.map((r) => ({
            kind: r.kind === "grand" ? "grand" : r.kind,
            cells: r.cells.map((c, i) => formatCell(c, table.formats[i] ?? "text")),
            red: r.cells.flatMap((c, i) => (table.formats[i] === "money" && typeof c === "number" && c < 0 ? [i] : [])),
          })),
          note: notes[shownType],
        },
        fileBase,
      );
    } catch (err) {
      console.error(err);
      setLoadError("The PDF could not be created. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  };

  /* ---------------- render ---------------- */

  if (ready && !allowed) {
    return (
      <div className="w-full space-y-5">
        <Breadcrumbs items={[{ label: "All Reports", href: `/${slug}/reports` }, { label: "Fixed Asset Reports" }]} />
        <ReportEmpty title="You don't have access to fixed asset reports." hint="Ask your administrator for the Fixed Asset Reports → View permission (Setup › Roles)." />
      </div>
    );
  }

  const selectCls = `${rkInput} pr-8`;
  const headCell = "bg-slate-50 px-3 py-3 font-bold dark:bg-slate-900/60";
  const cell = "border-b border-slate-100 px-3 py-2 dark:border-slate-800";
  const isNum = (f: CellFormat) => f === "money" || f === "int";

  /* Group rows can be collapsed: rows after a group row belong to it until the next group / grand row */
  let currentGroup = -1;

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs items={[{ label: "All Reports", href: `/${slug}/reports` }, { label: card.title }]} />

      <ReportHeroBar
        slug={slug}
        icon={card.icon}
        title="Fixed Asset Reports"
        subtitle="Depreciation, movements, disposals, transfers and asset summaries."
        canExport={hasData}
        onExcel={exportExcel}
      />

      <FilterCard showMore={false} onToggleMore={() => {}} validationError={validationError} loading={loading} onClear={clear} onGenerate={() => void generate()}>
        <Field label="Report Type" required>
          <select value={type} onChange={(e) => setType(e.target.value as FaReportType)} className={selectCls}>
            {FA_REPORT_CARDS.map((c) => (
              <option key={c.type} value={c.type}>
                {c.title}
              </option>
            ))}
          </select>
        </Field>
        <Field label="From Date" required>
          <DatePicker value={from} onChange={setFrom} className={rkInput} />
        </Field>
        <Field label={type === "summary" ? "To Date (as at)" : "To Date"} required>
          <DatePicker value={to} onChange={setTo} className={rkInput} />
        </Field>
        <Field label="Asset Category">
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={selectCls}>
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Location">
          <select value={locationId} onChange={(e) => setLocationId(e.target.value)} className={selectCls}>
            <option value="">All Locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select value={status} onChange={(e) => setStatus(e.target.value)} disabled={type === "disposal"} className={selectCls}>
            <option value="">All Statuses</option>
            {(Object.keys(FA_STATUS_LABELS) as FaAssetStatus[]).map((s) => (
              <option key={s} value={s}>
                {FA_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={includeDisposed}
              disabled={type === "disposal" || type === "movement"}
              onChange={(e) => setIncludeDisposed(e.target.checked)}
              className="h-4 w-4 accent-emerald-700"
            />
            Include disposed assets
          </label>
        </div>
      </FilterCard>

      {/* Report type cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 print:hidden">
        {FA_REPORT_CARDS.map((c) => {
          const active = c.type === type;
          return (
            <button
              key={c.type}
              type="button"
              onClick={() => setType(c.type)}
              className={`${rkCard} flex flex-col items-start gap-2 p-5 text-left transition hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md ${
                active ? "border-emerald-500 ring-2 ring-emerald-500/30" : ""
              }`}
            >
              <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${active ? "bg-emerald-700 text-white" : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40"}`}>
                <Icon icon={c.icon} className="h-6 w-6" />
              </span>
              <span className="text-base font-bold text-slate-900 dark:text-white">{c.title}</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">{c.text}</span>
            </button>
          );
        })}
      </div>

      <ErrorBanner message={loadError} />

      {loading ? (
        <ReportLoading text={`Preparing the ${card.title}...`} />
      ) : !hasData ? (
        <ReportEmpty
          title={result ? "Nothing to show for these filters." : "Choose a report and the dates, then generate the report."}
          hint={result ? notes[result.type] : "Results open in a pop-up, with PDF and Excel downloads."}
        />
      ) : (
        <section className={`${rkCard} flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300 dark:ring-emerald-800">
              <Icon icon={shownCard.icon} className="h-6 w-6" />
            </span>
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">{shownCard.title} is ready</p>
              <p className="text-xs text-slate-500">
                {periodText} · {result?.rows.length} {result?.rows.length === 1 ? "line" : "lines"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setResultsOpen(true)}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
          >
            <Icon icon="tabler:eye" className="h-5 w-5" />
            View Results
          </button>
        </section>
      )}

      <ReportResultsModal
        open={resultsOpen && hasData}
        icon={shownCard.icon}
        title={shownCard.title}
        subtitle={subtitle}
        onClose={() => setResultsOpen(false)}
        onPdf={() => void exportPdf()}
        onExcel={exportExcel}
        pdfBusy={pdfBusy}
        toolbar={
          shownType === "summary" || table?.rows.some((r) => r.kind === "group") ? (
            <div className="flex flex-wrap items-end gap-3">
              {shownType === "summary" && (
                <>
                  <div>
                    <p className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400">Group by</p>
                    <Segmented
                      value={group}
                      onChange={(v) => {
                        setGroup(v);
                        setCollapsed({});
                      }}
                      options={[
                        { value: "category", label: "Category" },
                        { value: "location", label: "Location" },
                        { value: "status", label: "Status" },
                      ]}
                    />
                  </div>
                  <div>
                    <p className="mb-1 text-[11px] font-semibold text-slate-600 dark:text-slate-400">Show</p>
                    <Segmented
                      value={detail ? "detail" : "summary"}
                      onChange={(v) => {
                        setDetail(v === "detail");
                        setCollapsed({});
                      }}
                      options={[
                        { value: "summary", label: "Summary" },
                        { value: "detail", label: "Assets" },
                      ]}
                    />
                  </div>
                </>
              )}
              {table?.rows.some((r) => r.kind === "group") && (
                <div className="ml-auto flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setCollapsed({})}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    <Icon icon="tabler:arrows-maximize" className="h-3.5 w-3.5" />
                    Expand all
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollapsed(Object.fromEntries(table.rows.map((r, i) => [i, r.kind === "group"]).filter(([, g]) => g)))}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:border-emerald-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    <Icon icon="tabler:arrows-minimize" className="h-3.5 w-3.5" />
                    Collapse all
                  </button>
                </div>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kpis.map((k, i) => (
            <KpiCard key={k.label} tone={KPI_TONE_ORDER[i % KPI_TONE_ORDER.length]} icon={k.icon} label={k.label} value={k.value} aside={k.aside} />
          ))}
        </div>

        {table && (
          <section className={`${rkCard} overflow-hidden`}>
            <div className="overflow-x-auto p-2">
              <table className="w-full border-separate border-spacing-0 text-left text-[13px]" style={{ minWidth: table.minWidth }}>
                <thead>
                  <tr className="text-[12px] text-slate-900 dark:text-white">
                    {table.headers.map((h, i) => (
                      <th
                        key={h}
                        className={`${headCell} ${isNum(table.formats[i]) ? "text-right" : ""} ${i === 0 ? "rounded-l-lg pl-4" : ""} ${
                          i === table.headers.length - 1 ? "rounded-r-lg pr-4" : ""
                        }`}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="text-slate-800 dark:text-slate-200">
                  {table.rows.map((r, idx) => {
                    if (r.kind === "group") {
                      currentGroup = idx;
                      const open = !collapsed[idx];
                      return (
                        <Fragment key={idx}>
                          <tr>
                            <td colSpan={table.headers.length} className="h-2" />
                          </tr>
                          <tr className="bg-emerald-50 text-slate-900 dark:bg-emerald-950/30 dark:text-white">
                            <td colSpan={table.headers.length} className="rounded-lg px-3 py-2.5">
                              <button
                                type="button"
                                onClick={() => setCollapsed((p) => ({ ...p, [idx]: !p[idx] }))}
                                aria-expanded={open}
                                className="inline-flex items-center gap-2 text-[14px] font-bold"
                              >
                                <Icon icon="tabler:chevron-down" className={`h-4 w-4 transition-transform ${open ? "" : "-rotate-90"}`} />
                                {String(r.cells[0])}
                              </button>
                            </td>
                          </tr>
                        </Fragment>
                      );
                    }
                    if (r.kind === "grand") {
                      currentGroup = -1;
                      return (
                        <Fragment key={idx}>
                          <tr>
                            <td colSpan={table.headers.length} className="h-3" />
                          </tr>
                          <tr className="bg-emerald-900 text-[14px] font-bold text-white">
                            {table.headers.map((_, i) => (
                              <td
                                key={i}
                                className={`whitespace-nowrap px-3 py-3 ${isNum(table.formats[i]) ? "text-right tabular-nums" : ""} ${i === 0 ? "rounded-l-lg pl-4" : ""} ${
                                  i === table.headers.length - 1 ? "rounded-r-lg pr-4" : ""
                                }`}
                              >
                                {formatCell(r.cells[i] ?? null, table.formats[i])}
                              </td>
                            ))}
                          </tr>
                        </Fragment>
                      );
                    }
                    if (currentGroup >= 0 && collapsed[currentGroup] && r.kind === "row") return null;
                    const sub = r.kind === "subtotal";
                    return (
                      <tr key={idx} className={sub ? "bg-slate-50 font-semibold dark:bg-slate-900/40" : "transition hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20"}>
                        {table.headers.map((_, i) => {
                          const v = r.cells[i] ?? null;
                          const f = table.formats[i];
                          const neg = f === "money" && typeof v === "number" && v < 0;
                          const assetCol = table.headers[i] === "Asset No." && r.assetId && r.kind === "row";
                          return (
                            <td
                              key={i}
                              className={`${cell} ${isNum(f) ? "whitespace-nowrap text-right tabular-nums" : ""} ${i === 0 && currentGroup >= 0 ? "pl-9" : i === 0 ? "pl-4" : ""} ${
                                neg ? "text-rose-600" : ""
                              }`}
                            >
                              {assetCol ? (
                                <a
                                  href={`/${slug}/fixed-assets/assets/${r.assetId}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-semibold text-emerald-700 hover:underline dark:text-emerald-400"
                                >
                                  {formatCell(v, f)}
                                </a>
                              ) : (
                                formatCell(v, f) || (f === "text" ? "" : "–")
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-500 dark:border-slate-800">{notes[shownType]}</p>
          </section>
        )}
      </ReportResultsModal>
    </div>
  );
}
