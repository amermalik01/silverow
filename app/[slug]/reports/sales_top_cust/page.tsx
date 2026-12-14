// app/[slug]/reports/sales_top_cust/page.tsx
// Top Customer Sales: each salesperson's top N customers by net sales
// (posted invoices less credit notes) over a period.

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format, startOfDay, startOfMonth } from "date-fns";
import * as XLSX from "xlsx";

import SalespersonLookupModal, { Employee } from "@/app/components/shared/modals/SalespersonLookupModal";
import { DatePicker } from "@/components/ui/date-picker";
import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import {
  ErrorBanner,
  Field,
  FilterCard,
  GrandTotalPanel,
  GroupCard,
  KpiTiles,
  LookupField,
  ReportEmpty,
  ReportHeroBar,
  ReportLoading,
  fmtDate,
  fmtMoney,
  rkBody,
  rkFootRow,
  rkHeadRow,
  rkHeadStrong,
  rkInput,
  rkRow,
  rkTh,
  useCompanyName,
} from "@/app/components/reports/ReportKit";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type SalesDoc = {
  id: string;
  doc_type: "Invoice" | "Credit Note";
  customer_id: string;
  customer_no: string;
  customer_name: string;
  salesperson_id: string | null;
  salesperson: string;
  amount_excl: number;
  amount_incl: number;
};

type CustomerTotal = {
  key: string;
  customer_no: string;
  customer_name: string;
  invoices: number;
  creditNotes: number;
  net: number;
  incl: number;
};

type SalespersonBlock = {
  key: string;
  name: string;
  customers: CustomerTotal[];
  top: CustomerTotal[];
  others: { count: number; net: number; incl: number };
  net: number;
  incl: number;
};

type Generated = { from: Date; to: Date; topN: number };

const NO_SALESPERSON = "No salesperson";
const DEFAULT_TOP = 10;
const MAX_TOP = 100;
const red = (v: number) => (v < -0.004 ? "text-rose-600 dark:text-rose-400" : "");

function RankBadge({ rank }: { rank: number }) {
  return (
    <span
      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold ${
        rank <= 3 ? "bg-emerald-700 text-white" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
      }`}
    >
      {rank}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

export default function TopCustomerSalesReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromDate, setFromDate] = useState<Date | undefined>(startOfMonth(new Date()));
  const [toDate, setToDate] = useState<Date | undefined>(startOfDay(new Date()));
  const [salespersons, setSalespersons] = useState<Employee[]>([]);
  const [salespersonModal, setSalespersonModal] = useState(false);
  const [topText, setTopText] = useState(String(DEFAULT_TOP));

  // Results
  const [docs, setDocs] = useState<SalesDoc[]>([]);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const handleGenerateReport = async () => {
    if (!fromDate || !toDate) {
      setValidationError("Please choose both the Start and End dates.");
      return;
    }
    if (fromDate > toDate) {
      setValidationError("The Start date must be on or before the End date.");
      return;
    }
    const topN = Number(topText);
    if (!Number.isInteger(topN) || topN < 1 || topN > MAX_TOP) {
      setValidationError(`"Filter By" must be a whole number from 1 to ${MAX_TOP}.`);
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const query = new URLSearchParams();
      query.append("fromDate", format(fromDate, "yyyy-MM-dd"));
      query.append("toDate", format(toDate, "yyyy-MM-dd"));
      if (salespersons.length) query.append("salespersonIds", salespersons.map((s) => s.id).join(","));

      const res = await fetch(`/api/reports/sales-fig-cust?${query.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to generate the top customer sales.");

      setDocs(Array.isArray(json.data) ? json.data : []);
      setGenerated({ from: fromDate, to: toDate, topN });
      setCollapsed({});
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setFromDate(startOfMonth(new Date()));
    setToDate(startOfDay(new Date()));
    setSalespersons([]);
    setTopText(String(DEFAULT_TOP));
    setDocs([]);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const topN = generated?.topN ?? DEFAULT_TOP;

  /* Per salesperson: customers ranked by net sales, top N kept, the rest summed */
  const blocks = useMemo(() => {
    const people = new Map<string, { name: string; customers: Map<string, CustomerTotal> }>();
    docs.forEach((d) => {
      const pKey = d.salesperson_id || d.salesperson || NO_SALESPERSON;
      const person = people.get(pKey) ?? { name: d.salesperson || NO_SALESPERSON, customers: new Map() };
      const cKey = d.customer_id || d.customer_name;
      const c =
        person.customers.get(cKey) ??
        ({ key: cKey, customer_no: d.customer_no, customer_name: d.customer_name, invoices: 0, creditNotes: 0, net: 0, incl: 0 } as CustomerTotal);
      if (d.doc_type === "Credit Note") c.creditNotes += 1;
      else c.invoices += 1;
      c.net += d.amount_excl;
      c.incl += d.amount_incl;
      person.customers.set(cKey, c);
      people.set(pKey, person);
    });

    const out: SalespersonBlock[] = [...people.entries()].map(([key, p]) => {
      const customers = [...p.customers.values()].sort((a, b) => b.net - a.net);
      const top = customers.slice(0, topN);
      const rest = customers.slice(topN);
      return {
        key,
        name: p.name,
        customers,
        top,
        others: {
          count: rest.length,
          net: rest.reduce((s, c) => s + c.net, 0),
          incl: rest.reduce((s, c) => s + c.incl, 0),
        },
        net: customers.reduce((s, c) => s + c.net, 0),
        incl: customers.reduce((s, c) => s + c.incl, 0),
      };
    });
    // Biggest salesperson first, "No salesperson" last
    return out.sort((a, b) => (a.key === NO_SALESPERSON ? 1 : b.key === NO_SALESPERSON ? -1 : b.net - a.net));
  }, [docs, topN]);

  const totals = useMemo(() => {
    const net = blocks.reduce((s, b) => s + b.net, 0);
    const topNet = blocks.reduce((s, b) => s + b.top.reduce((t, c) => t + c.net, 0), 0);
    const incl = blocks.reduce((s, b) => s + b.incl, 0);
    const ranked = blocks.reduce((s, b) => s + b.top.length, 0);
    return { net, topNet, incl, ranked, others: net - topNet };
  }, [blocks]);

  const hasData = docs.length > 0;
  const periodText = generated ? `${fmtDate(generated.from)} – ${fmtDate(generated.to)}` : "";
  const pct = (v: number, of: number) => (of > 0 ? (v / of) * 100 : 0);

  const exportTo = (bookType: "xlsx" | "csv") => {
    const rows = blocks.flatMap((b) => [
      ...b.top.map((c, i) => ({
        Salesperson: b.name,
        Rank: i + 1,
        "Customer No.": c.customer_no,
        "Customer Name": c.customer_name,
        Invoices: c.invoices,
        "Credit Notes": c.creditNotes,
        "Net Sales Excl. VAT (LCY)": Math.round(c.net * 100) / 100,
        "Net Sales Incl. VAT (LCY)": Math.round(c.incl * 100) / 100,
        "Share of Salesperson %": Math.round(pct(c.net, b.net) * 10) / 10,
      })),
      ...(b.others.count
        ? [
            {
              Salesperson: b.name,
              Rank: "",
              "Customer No.": "",
              "Customer Name": `All other customers (${b.others.count})`,
              Invoices: "",
              "Credit Notes": "",
              "Net Sales Excl. VAT (LCY)": Math.round(b.others.net * 100) / 100,
              "Net Sales Incl. VAT (LCY)": Math.round(b.others.incl * 100) / 100,
              "Share of Salesperson %": Math.round(pct(b.others.net, b.net) * 10) / 10,
            },
          ]
        : []),
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), `Top ${topN} Customers`);
    XLSX.writeFile(wb, `Top_Customer_Sales_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Top Customer Sales" },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:trophy"
        title="Top Customer Sales"
        subtitle="Each salesperson's biggest customers by net sales over a period."
        canExport={hasData}
        onExcel={() => exportTo("xlsx")}
        onCsv={() => exportTo("csv")}
      />

      <FilterCard
        showMore={false}
        onToggleMore={() => {}}
        validationError={validationError}
        loading={loading}
        onClear={handleClearFilters}
        onGenerate={() => void handleGenerateReport()}
      >
        <Field label="Start Date" required>
          <DatePicker
            value={fromDate}
            onChange={(d) => {
              setFromDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="End Date" required>
          <DatePicker
            value={toDate}
            onChange={(d) => {
              setToDate(d);
              if (d) setValidationError(null);
            }}
            className={rkInput}
          />
        </Field>
        <Field label="Salesperson(s)">
          <LookupField
            value={salespersons.map((s) => [s.employee_code, s.display_name].filter(Boolean).join(" - ")).join("; ")}
            placeholder="All salespersons"
            count={salespersons.length}
            onOpen={() => setSalespersonModal(true)}
            onClear={() => setSalespersons([])}
          />
        </Field>
        <Field label="Filter By (Top customers)" required>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">Top</span>
            <input
              type="number"
              min={1}
              max={MAX_TOP}
              step={1}
              value={topText}
              onChange={(e) => {
                setTopText(e.target.value.replace(/[^\d]/g, "").slice(0, 3));
                setValidationError(null);
              }}
              onKeyDown={(e) => e.key === "Enter" && void handleGenerateReport()}
              className={`${rkInput} w-24 text-right tabular-nums`}
            />
            <div className="flex gap-1">
              {[5, 10, 20].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTopText(String(n))}
                  className={`h-8 rounded-lg px-2.5 text-xs font-semibold transition ${
                    topText === String(n)
                      ? "bg-emerald-700 text-white"
                      : "border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Top {topN} Customer Sales by Salesperson</h1>
          <p className="text-sm">
            {companyName} · {periodText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Salespersons", value: blocks.length.toLocaleString("en-GB"), icon: "tabler:user-star", tone: "emerald" },
            { label: `Top ${topN} customers each`, value: totals.ranked.toLocaleString("en-GB"), icon: "tabler:trophy", tone: "teal" },
            {
              label: `Top customers · ${pct(totals.topNet, totals.net).toFixed(1)}% of sales`,
              value: fmtMoney(totals.topNet),
              icon: "tabler:coins",
              tone: "lime",
            },
            { label: "Net Sales Excl. VAT", value: fmtMoney(totals.net), icon: "tabler:chart-bar", tone: "amber" },
          ]}
        />
      )}

      {loading ? (
        <ReportLoading text="Ranking customers..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No posted sales for these filters." : "Set your filters and generate the report."}
          hint={
            generated
              ? `No posted invoices or credit notes between ${periodText}. Try another period or fewer salespersons.`
              : "For each salesperson, the customers with the highest net sales (invoices less credit notes)."
          }
        />
      ) : (
        <div className="space-y-4">
          {blocks.map((b) => {
            const topNet = b.top.reduce((s, c) => s + c.net, 0);
            return (
              <GroupCard
                key={b.key}
                icon="tabler:user-star"
                title={b.name}
                subtitle={`${periodText} · top ${b.top.length} of ${b.customers.length} ${b.customers.length === 1 ? "customer" : "customers"}`}
                chips={[
                  { text: `Top ${b.top.length}: ${fmtMoney(topNet)}`, tone: "teal" },
                  { text: `${pct(topNet, b.net).toFixed(1)}% of sales`, tone: "plain" },
                  { text: `Net ${fmtMoney(b.net)}`, tone: "solid" },
                ]}
                collapsed={Boolean(collapsed[b.key])}
                onToggle={() => setCollapsed((prev) => ({ ...prev, [b.key]: !prev[b.key] }))}
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className={rkHeadRow}>
                        <th className={`${rkTh} w-14 pl-5 text-center`}>Rank</th>
                        <th className={rkTh}>Customer No.</th>
                        <th className={rkTh}>Customer Name</th>
                        <th className={`${rkTh} text-right`}>Invoices</th>
                        <th className={`${rkTh} text-right`}>Credit Notes</th>
                        <th className={`${rkTh} ${rkHeadStrong} text-right`}>Net Sales (LCY)</th>
                        <th className={`${rkTh} text-right`}>Incl. VAT (LCY)</th>
                        <th className={`${rkTh} w-[170px] pr-5`}>Share of Salesperson</th>
                      </tr>
                    </thead>
                    <tbody className={rkBody}>
                      {b.top.map((c, i) => {
                        const s = pct(c.net, b.net);
                        return (
                          <tr key={c.key} className={rkRow}>
                            <td className="px-3 py-2 pl-5 text-center">
                              <RankBadge rank={i + 1} />
                            </td>
                            <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-emerald-800 dark:text-emerald-400">
                              {c.customer_no || "—"}
                            </td>
                            <td className="min-w-[200px] px-3 py-2 text-slate-900 dark:text-slate-100">{c.customer_name}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{c.invoices}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{c.creditNotes || "—"}</td>
                            <td className={`bg-emerald-100/40 px-3 py-2 text-right font-bold tabular-nums text-emerald-800 dark:bg-emerald-950/20 dark:text-emerald-400 ${red(c.net)}`}>
                              {fmtMoney(c.net)}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold tabular-nums">{fmtMoney(c.incl)}</td>
                            <td className="px-3 py-2 pr-5">
                              <div className="flex items-center gap-2">
                                <div className="h-2 flex-1 overflow-hidden rounded-full bg-emerald-100 dark:bg-emerald-950/50">
                                  <div
                                    className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-teal-500"
                                    style={{ width: `${Math.min(100, Math.max(0, s))}%` }}
                                  />
                                </div>
                                <span className="w-11 text-right text-[11px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">{s.toFixed(1)}%</span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {b.others.count > 0 && (
                        <tr className="bg-slate-50 text-slate-600 dark:bg-slate-900/50 dark:text-slate-300">
                          <td className="px-3 py-2 pl-5" />
                          <td colSpan={4} className="px-3 py-2 italic">
                            All other customers ({b.others.count})
                          </td>
                          <td className={`px-3 py-2 text-right font-semibold tabular-nums ${red(b.others.net)}`}>{fmtMoney(b.others.net)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(b.others.incl)}</td>
                          <td className="px-3 py-2 pr-5 text-[11px] tabular-nums">{pct(b.others.net, b.net).toFixed(1)}%</td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      <tr className={rkFootRow}>
                        <td colSpan={5} className="px-3 py-2.5 pl-5 text-right">
                          Salesperson Total
                        </td>
                        <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(b.net)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(b.incl)}</td>
                        <td className="px-3 py-2.5 pr-5" />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </GroupCard>
            );
          })}

          <GrandTotalPanel
            title={`Grand Total · ${periodText}`}
            items={[
              { label: `Top ${topN} customers (each salesperson)`, value: fmtMoney(totals.topNet), tone: "text-emerald-100" },
              { label: "All other customers", value: fmtMoney(totals.others) },
              { label: "Net Sales Excl. VAT", value: fmtMoney(totals.net), tone: "text-emerald-100" },
            ]}
            note="Net sales are posted sales invoices less posted credit notes, in local currency. Documents without a salesperson are under “No salesperson”."
          />
        </div>
      )}

      {salespersonModal && (
        <SalespersonLookupModal
          open={salespersonModal}
          multiple={true}
          onClose={() => setSalespersonModal(false)}
          onSelectMultiple={(list: Employee[]) => setSalespersons(list)}
        />
      )}
    </div>
  );
}
