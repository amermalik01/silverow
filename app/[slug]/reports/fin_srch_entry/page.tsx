// app/[slug]/reports/fin_srch_entry/page.tsx
// Search Record by Entry No.: general ledger entries in an entry number range.

"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { format } from "date-fns";
import * as XLSX from "xlsx";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import {
  ErrorBanner,
  Field,
  FilterCard,
  GrandTotalPanel,
  GroupCard,
  KpiTiles,
  ReportEmpty,
  ReportHeroBar,
  ReportLoading,
  Segmented,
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

type EntryRow = {
  id: string;
  entry_no: number;
  posting_date: string;
  document_no: string;
  doc_type: string;
  gl_account_no: string;
  gl_account_name: string;
  source_no: string;
  source_name: string;
  debit: number;
  credit: number;
  posted_by: string;
  posted_at: string | null;
};

type View = "list" | "account";
type Generated = { from: number; to: number };

const digits = (v: string) => v.replace(/\D/g, "").slice(0, 12);

export default function SearchRecordByEntryNoReport() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const companyName = useCompanyName();

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Filters
  const [fromEntry, setFromEntry] = useState("");
  const [toEntry, setToEntry] = useState("");

  // Results
  const [rows, setRows] = useState<EntryRow[]>([]);
  const [truncated, setTruncated] = useState<number | null>(null);
  const [generated, setGenerated] = useState<Generated | null>(null);
  const [view, setView] = useState<View>("list");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const handleGenerateReport = async () => {
    if (!fromEntry || !toEntry) {
      setValidationError("Please enter both the From and To entry numbers.");
      return;
    }
    const from = Number(fromEntry);
    const to = Number(toEntry);
    if (from > to) {
      setValidationError("The From entry number must not be greater than the To entry number.");
      return;
    }
    setValidationError(null);
    setLoadError(null);

    try {
      setLoading(true);
      const res = await fetch(`/api/reports/fin-srch-entry?fromEntry=${from}&toEntry=${to}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Failed to search the entries.");
      setRows(Array.isArray(json.data) ? json.data : []);
      setTruncated(json.truncated ? Number(json.maxRows) || null : null);
      setGenerated({ from, to });
      setCollapsed({});
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "Failed to generate the report.");
    } finally {
      setLoading(false);
    }
  };

  const handleClearFilters = () => {
    setFromEntry("");
    setToEntry("");
    setRows([]);
    setTruncated(null);
    setGenerated(null);
    setValidationError(null);
    setLoadError(null);
  };

  const totals = useMemo(() => {
    const debit = rows.reduce((s, r) => s + r.debit, 0);
    const credit = rows.reduce((s, r) => s + r.credit, 0);
    return { debit, credit, diff: Math.round((debit - credit) * 100) / 100, accounts: new Set(rows.map((r) => r.gl_account_no)).size };
  }, [rows]);

  const byAccount = useMemo(() => {
    const map = new Map<string, { no: string; name: string; rows: EntryRow[] }>();
    rows.forEach((r) => {
      const g = map.get(r.gl_account_no) ?? { no: r.gl_account_no, name: r.gl_account_name, rows: [] };
      g.rows.push(r);
      map.set(r.gl_account_no, g);
    });
    return [...map.values()].sort((a, b) => a.no.localeCompare(b.no, undefined, { numeric: true }));
  }, [rows]);

  const hasData = rows.length > 0;
  const rangeText = generated ? `Entry No. from ${generated.from} to ${generated.to}` : "";
  const balanced = Math.abs(totals.diff) < 0.01;

  const postedOn = (v: string | null) => (v ? fmtDate(v) : "—");

  const exportTo = (bookType: "xlsx" | "csv") => {
    const data = rows.map((r) => ({
      "Posting Date": fmtDate(r.posting_date),
      "Doc. No.": r.document_no,
      "Doc. Type": r.doc_type,
      "GL Account No.": r.gl_account_no,
      "GL Account": r.gl_account_name,
      "Source No.": r.source_no,
      "Debit Amount": r.debit || "",
      "Credit Amount": r.credit || "",
      "Posted By": r.posted_by,
      "Posted On": postedOn(r.posted_at),
      "Entry No.": r.entry_no,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), "Entries");
    XLSX.writeFile(wb, `GL_Entries_${generated?.from ?? ""}-${generated?.to ?? ""}_${format(new Date(), "yyyyMMdd")}.${bookType}`, { bookType });
  };

  const renderTable = (list: EntryRow[], footLabel: string, showAccount: boolean) => {
    const debit = list.reduce((s, r) => s + r.debit, 0);
    const credit = list.reduce((s, r) => s + r.credit, 0);
    return (
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className={rkHeadRow}>
              <th className={`${rkTh} pl-5`}>Posting Date</th>
              <th className={rkTh}>Doc. No.</th>
              <th className={rkTh}>Doc. Type</th>
              {showAccount && <th className={rkTh}>GL Account No.</th>}
              {showAccount && <th className={rkTh}>GL Account</th>}
              <th className={rkTh}>Source No.</th>
              <th className={`${rkTh} ${rkHeadStrong} text-right`}>Debit Amount</th>
              <th className={`${rkTh} ${rkHeadStrong} text-right`}>Credit Amount</th>
              <th className={rkTh}>Posted By</th>
              <th className={rkTh}>Posted On</th>
              <th className={`${rkTh} pr-5 text-right`}>Entry No.</th>
            </tr>
          </thead>
          <tbody className={rkBody}>
            {list.map((r) => (
              <tr key={r.id} className={rkRow}>
                <td className="whitespace-nowrap px-3 py-2 pl-5">{fmtDate(r.posting_date)}</td>
                <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold text-emerald-800 dark:text-emerald-400">{r.document_no || "—"}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {r.doc_type ? (
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {r.doc_type}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                {showAccount && <td className="whitespace-nowrap px-3 py-2 font-mono font-semibold">{r.gl_account_no}</td>}
                {showAccount && <td className="min-w-[170px] px-3 py-2 text-slate-900 dark:text-slate-100">{r.gl_account_name}</td>}
                <td className="whitespace-nowrap px-3 py-2" title={r.source_name || undefined}>
                  {r.source_no || "—"}
                </td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.debit ? fmtMoney(r.debit) : ""}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.credit ? fmtMoney(r.credit) : ""}</td>
                <td className="px-3 py-2">{r.posted_by}</td>
                <td className="whitespace-nowrap px-3 py-2">{postedOn(r.posted_at)}</td>
                <td className="px-3 py-2 pr-5 text-right font-mono tabular-nums">{r.entry_no}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className={rkFootRow}>
              <td colSpan={showAccount ? 6 : 4} className="px-3 py-2.5 pl-5 text-right">
                {footLabel}
              </td>
              <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(debit)}</td>
              <td className="bg-emerald-700 px-3 py-2.5 text-right tabular-nums text-white">{fmtMoney(credit)}</td>
              <td colSpan={3} className="px-3 py-2.5 pr-5" />
            </tr>
          </tfoot>
        </table>
      </div>
    );
  };

  return (
    <div className="w-full space-y-5">
      <Breadcrumbs
        items={[
          { label: "All Reports", href: `/${slug}/reports` },
          { label: "Search Record by Entry No." },
        ]}
      />

      <ReportHeroBar
        slug={slug}
        icon="tabler:list-search"
        title="Search Record by Entry No."
        subtitle="General ledger entries in an entry number range, with account, source and who posted them."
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
        <Field label="Entry No. From" required>
          <input
            inputMode="numeric"
            value={fromEntry}
            onChange={(e) => {
              setFromEntry(digits(e.target.value));
              setValidationError(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && void handleGenerateReport()}
            placeholder="e.g. 1000"
            className={rkInput}
          />
        </Field>
        <Field label="Entry No. To" required>
          <input
            inputMode="numeric"
            value={toEntry}
            onChange={(e) => {
              setToEntry(digits(e.target.value));
              setValidationError(null);
            }}
            onKeyDown={(e) => e.key === "Enter" && void handleGenerateReport()}
            placeholder="e.g. 5000"
            className={rkInput}
          />
        </Field>
      </FilterCard>

      <ErrorBanner message={loadError} />

      {hasData && generated && (
        <div className="hidden print:block">
          <h1 className="text-xl font-bold">Search Record by Entry No.</h1>
          <p className="text-sm">
            {companyName} · {rangeText}
          </p>
        </div>
      )}

      {hasData && (
        <KpiTiles
          items={[
            { label: "Entries", value: rows.length.toLocaleString("en-GB"), icon: "tabler:list-numbers", tone: "emerald" },
            { label: "G/L Accounts", value: totals.accounts.toLocaleString("en-GB"), icon: "tabler:book-2", tone: "teal" },
            { label: "Total Debit", value: fmtMoney(totals.debit), icon: "tabler:arrow-down-right", tone: "lime" },
            { label: "Total Credit", value: fmtMoney(totals.credit), icon: "tabler:arrow-up-right", tone: "amber" },
          ]}
        />
      )}

      {truncated && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
          Showing the first {truncated.toLocaleString("en-GB")} entries only. Narrow the entry number range to see the rest.
        </div>
      )}

      {loading ? (
        <ReportLoading text="Searching ledger entries..." />
      ) : !hasData ? (
        <ReportEmpty
          title={generated ? "No ledger entries in this range." : "Enter an entry number range and generate the report."}
          hint={
            generated
              ? `No general ledger entries were found for ${rangeText.toLowerCase()}.`
              : "Entry numbers are the G/L entry numbers shown in Posted Entries and the ledger drill-downs."
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
            <p className="text-xs text-slate-500">
              {rangeText}
              {companyName ? ` · ${companyName}` : ""}
            </p>
            <div className="w-72">
              <Segmented
                value={view}
                onChange={setView}
                options={[
                  { value: "list", label: "List" },
                  { value: "account", label: "By G/L account" },
                ]}
              />
            </div>
          </div>

          {view === "list" ? (
            <GroupCard
              icon="tabler:list-search"
              title="General ledger entries"
              subtitle={`${rangeText} · ${rows.length} ${rows.length === 1 ? "entry" : "entries"}`}
            >
              {renderTable(rows, "Total", true)}
            </GroupCard>
          ) : (
            byAccount.map((g) => {
              const debit = g.rows.reduce((s, r) => s + r.debit, 0);
              const credit = g.rows.reduce((s, r) => s + r.credit, 0);
              const net = debit - credit;
              return (
                <GroupCard
                  key={g.no}
                  icon="tabler:book-2"
                  title={
                    <>
                      <span className="font-mono text-emerald-800 dark:text-emerald-400">{g.no}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      {g.name}
                    </>
                  }
                  subtitle={`${g.rows.length} ${g.rows.length === 1 ? "entry" : "entries"}`}
                  chips={[
                    { text: `Dr ${fmtMoney(debit)}`, tone: "teal" },
                    { text: `Cr ${fmtMoney(credit)}`, tone: "plain" },
                    { text: `Net ${net < 0 ? `${fmtMoney(-net)} Cr` : `${fmtMoney(net)} Dr`}`, tone: "solid" },
                  ]}
                  collapsed={Boolean(collapsed[g.no])}
                  onToggle={() => setCollapsed((prev) => ({ ...prev, [g.no]: !prev[g.no] }))}
                >
                  {renderTable(g.rows, "Account Total", false)}
                </GroupCard>
              );
            })
          )}

          <GrandTotalPanel
            title={`Grand Total · ${rangeText}`}
            items={[
              { label: "Entries", value: rows.length.toLocaleString("en-GB") },
              { label: "Total Debit", value: fmtMoney(totals.debit), tone: "text-emerald-100" },
              { label: "Total Credit", value: fmtMoney(totals.credit), tone: "text-emerald-100" },
            ]}
            note={
              balanced
                ? "Debits equal credits for these entries."
                : `Debits and credits differ by ${fmtMoney(Math.abs(totals.diff))}: the range may cut through a posting, so its other side falls outside these entry numbers.`
            }
          />
        </div>
      )}
    </div>
  );
}
