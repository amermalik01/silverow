// app/components/fixed-assets/revaluations/AssetRevaluationView.tsx
// Fixed Assets › Revaluation: bring the carrying value of one or more assets to their current
// fair value (IAS 16 revaluation model). Saved as a draft or posted to the G/L; the history
// below lists every revaluation.

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";
import * as XLSX from "xlsx";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import GLAccountLookupModal, { type GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";
import { DatePicker } from "@/components/ui/date-picker";
import type { FaAssetListRow, FaRevaluation, FaRevaluationMethod, FaRevaluationPreviewLine } from "@/types/fixed-asset";
import { FA_REVALUATION_METHOD_LABELS } from "@/types/fixed-asset";

import { CategoryChip, ConfirmModal, FA_BASE, FaSelect, Field, SectionCard, btnPrimary, btnSecondary, faFetch, formatDate, inputClass, makeFaMoney } from "../faUi";
import { useFaAccess } from "../hooks/useFaAccess";
import { useFaCurrency, useNextNumber } from "../hooks/useFaAsset";
import AssetMultiSelectModal from "./AssetMultiSelectModal";

type Line = {
  asset_id: string;
  asset_no: string;
  asset_name: string;
  category_name: string | null;
  category_icon: string | null;
  book_value: number;
  revalued: string;
  checked: boolean;
};

type FormState = {
  id: string;
  revaluation_no: string;
  status: "NEW" | "DRAFT" | "POSTED";
  revaluation_date: string;
  method: FaRevaluationMethod;
  surplus_account_id: string;
  surplus_account_label: string;
  pl_account_id: string;
  pl_account_label: string;
  remarks: string;
  journal_entry_no: string;
};

type AssetInfo = {
  asset_id: string;
  asset_no: string;
  asset_name: string;
  category_name: string | null;
  category_icon: string | null;
  book_value: number;
};

const blank = (): FormState => ({
  id: "",
  revaluation_no: "",
  status: "NEW",
  revaluation_date: format(new Date(), "yyyy-MM-dd"),
  method: "FAIR_VALUE",
  surplus_account_id: "",
  surplus_account_label: "",
  pl_account_id: "",
  pl_account_label: "",
  remarks: "",
  journal_entry_no: "",
});

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const pct = (book: number, change: number) => (book ? r2((change / book) * 100) : 0);

/** Money input that keeps what is typed ("12." stays "12."). */
function MoneyCell({ value, onChange, disabled, invalid }: { value: string; onChange: (v: string) => void; disabled?: boolean; invalid?: boolean }) {
  return (
    <input
      inputMode="decimal"
      value={value}
      disabled={disabled}
      placeholder="0.00"
      onChange={(e) => {
        let raw = e.target.value.replace(/[^0-9.]/g, "");
        const dot = raw.indexOf(".");
        if (dot >= 0) raw = raw.slice(0, dot + 1) + raw.slice(dot + 1).replace(/\./g, "").slice(0, 2);
        onChange(raw);
      }}
      className={`h-9 w-36 rounded-lg border bg-white px-3 text-right text-sm font-semibold tabular-nums text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:bg-slate-50 dark:bg-slate-900 dark:text-slate-100 ${
        invalid ? "border-rose-400" : "border-slate-300 dark:border-slate-700"
      }`}
    />
  );
}

const STATUS_STYLES: Record<string, string> = {
  DRAFT: "bg-amber-50 text-amber-700 ring-amber-200",
  POSTED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

type Pending = { kind: "post" | "post-row" | "delete"; row?: FaRevaluation } | null;

export default function AssetRevaluationView({ slug }: { slug: string }) {
  const access = useFaAccess();
  const currency = useFaCurrency();
  const money = useMemo(() => makeFaMoney(currency), [currency]);
  const { preview: nextNo, reload: reloadNextNo } = useNextNumber("revaluation");

  const [form, setForm] = useState<FormState>(blank);
  const [lines, setLines] = useState<Line[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState<"assets" | "surplus" | "pl" | null>(null);
  const [indexPercent, setIndexPercent] = useState("");
  const [preview, setPreview] = useState<Map<string, FaRevaluationPreviewLine>>(new Map());
  const [history, setHistory] = useState<FaRevaluation[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historySearch, setHistorySearch] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const historyRef = useRef<HTMLElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const posted = form.status === "POSTED";
  const canWrite = form.id ? access.canEdit : access.canCreate;
  const readOnly = posted || !canWrite;

  /* ---------------------------------------------------------------- totals */
  const totals = useMemo(() => {
    let book = 0;
    let revalued = 0;
    for (const l of lines) {
      book += l.book_value;
      revalued += l.revalued === "" ? l.book_value : Number(l.revalued) || 0;
    }
    let toPl = 0;
    let fromPl = 0;
    for (const p of preview.values()) {
      toPl += p.to_pl;
      fromPl += p.pl_reversed;
    }
    return { book: r2(book), revalued: r2(revalued), change: r2(revalued - book), toPl: r2(toPl), plReversed: r2(fromPl) };
  }, [lines, preview]);

  const needsPl = !posted && (totals.toPl > 0 || totals.plReversed > 0);

  /* ---------------------------------------------------------------- history */
  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const q = new URLSearchParams({ limit: "200" });
      if (historySearch.trim()) q.set("search", historySearch.trim());
      const res = await faFetch<{ data: FaRevaluation[] }>(`/api/fixed-assets/revaluations?${q}`);
      setHistory(res.data);
    } catch {
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [historySearch]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadHistory(), 250);
    return () => window.clearTimeout(t);
  }, [loadHistory]);

  /* ---------------------------------------------------------------- G/L split preview */
  const previewKey = useMemo(
    () => JSON.stringify([form.revaluation_date, lines.map((l) => [l.asset_id, l.revalued])]),
    [form.revaluation_date, lines],
  );
  useEffect(() => {
    if (posted || !lines.length) {
      if (!posted) setPreview(new Map());
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      faFetch<{ data: FaRevaluationPreviewLine[] }>("/api/fixed-assets/revaluations/preview", {
        method: "POST",
        body: JSON.stringify({
          revaluation_date: form.revaluation_date,
          lines: lines.filter((l) => l.revalued !== "").map((l) => ({ asset_id: l.asset_id, revalued_value: Number(l.revalued) || 0 })),
        }),
      })
        .then((r) => alive && setPreview(new Map(r.data.map((p) => [p.asset_id, p]))))
        .catch(() => alive && setPreview(new Map()));
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey, posted]);

  /* ---------------------------------------------------------------- editing */
  const set = <K extends keyof FormState>(key: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: v }));
    setErrors((e) => ({ ...e, [key]: "" }));
  };

  const reset = () => {
    setForm(blank());
    setLines([]);
    setErrors({});
    setPreview(new Map());
    setIndexPercent("");
  };

  const addAssets = (assets: AssetInfo[], values?: Map<string, number>) => {
    setLines((prev) => {
      const have = new Map(prev.map((l) => [l.asset_id, l]));
      for (const a of assets) {
        const v = values?.get(a.asset_no.toLowerCase());
        const existing = have.get(a.asset_id);
        if (existing) {
          if (v !== undefined) have.set(a.asset_id, { ...existing, revalued: String(v) });
          continue;
        }
        have.set(a.asset_id, {
          asset_id: a.asset_id,
          asset_no: a.asset_no,
          asset_name: a.asset_name,
          category_name: a.category_name,
          category_icon: a.category_icon,
          book_value: Number(a.book_value) || 0,
          revalued: v !== undefined ? String(v) : "",
          checked: true,
        });
      }
      return [...have.values()];
    });
    setErrors((e) => ({ ...e, lines: "" }));
  };

  const pickAssets = async (rows: FaAssetListRow[]) => {
    setPicker(null);
    if (!rows.length) return;
    try {
      const res = await faFetch<{ data: AssetInfo[] }>("/api/fixed-assets/revaluations/assets", {
        method: "POST",
        body: JSON.stringify({ ids: rows.map((r) => r.id) }),
      });
      addAssets(res.data);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not load the assets." });
    }
  };

  const setLine = (assetId: string, patch: Partial<Line>) => setLines((prev) => prev.map((l) => (l.asset_id === assetId ? { ...l, ...patch } : l)));

  const allChecked = lines.length > 0 && lines.every((l) => l.checked);
  const checkedCount = lines.filter((l) => l.checked).length;

  const removeChecked = () => setLines((prev) => prev.filter((l) => !l.checked));

  const applyIndex = () => {
    const p = Number(indexPercent);
    if (!Number.isFinite(p)) return;
    setLines((prev) => prev.map((l) => (l.checked ? { ...l, revalued: String(Math.max(0, r2(l.book_value * (1 + p / 100)))) } : l)));
  };

  /* ---------------------------------------------------------------- import */
  const importFile = async (file: File) => {
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, { header: 1, blankrows: false });
      if (rows.length < 2) throw new Error("The file has no rows to import.");
      const head = (rows[0] ?? []).map((h) => String(h ?? "").trim().toLowerCase());
      const assetCol = head.findIndex((h) => /asset\s*(no|number|code|#)|^asset$|^code$/.test(h));
      const valueCol = head.findIndex((h) => /reval|fair|new value|market/.test(h));
      if (assetCol < 0 || valueCol < 0) throw new Error('The first row must have the columns "Asset No." and "Revalued Value".');

      const values = new Map<string, number>();
      for (const row of rows.slice(1)) {
        const no = String(row[assetCol] ?? "").trim();
        const v = Number(String(row[valueCol] ?? "").replace(/[^0-9.-]/g, ""));
        if (no && Number.isFinite(v) && v >= 0) values.set(no.toLowerCase(), r2(v));
      }
      if (!values.size) throw new Error("No asset numbers with a revalued value were found.");

      const res = await faFetch<{ data: AssetInfo[]; notFound: string[] }>("/api/fixed-assets/revaluations/assets", {
        method: "POST",
        body: JSON.stringify({ asset_nos: [...values.keys()] }),
      });
      addAssets(res.data, values);
      setMessage({
        tone: res.notFound.length ? "error" : "ok",
        text: `${res.data.length} asset${res.data.length === 1 ? "" : "s"} imported.${
          res.notFound.length ? ` Not found or disposed: ${res.notFound.slice(0, 8).join(", ")}${res.notFound.length > 8 ? "…" : ""}.` : ""
        }`,
      });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not read the file." });
    } finally {
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const downloadTemplate = () => {
    const data = [["Asset No.", "Asset Description", "Current Book Value", "Revalued Value"], ...lines.map((l) => [l.asset_no, l.asset_name, l.book_value, l.revalued === "" ? "" : Number(l.revalued)])];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(data), "Revaluation");
    XLSX.writeFile(wb, "asset-revaluation-template.xlsx");
  };

  /* ---------------------------------------------------------------- save / post */
  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (!form.revaluation_date) e.revaluation_date = "Revaluation Date is required.";
    if (!form.surplus_account_id) e.surplus_account_id = "Choose the Revaluation Surplus account.";
    if (!lines.length) e.lines = "Select at least one asset to revalue.";
    if (lines.some((l) => l.revalued === "")) e.lines = "Enter the revalued value of every asset.";
    setErrors(e);
    return !Object.values(e).some(Boolean);
  };

  const submit = async (postIt: boolean) => {
    if (!validate()) return;
    setSaving(true);
    setMessage(null);
    try {
      const body = {
        revaluation_date: form.revaluation_date,
        method: form.method,
        surplus_account_id: form.surplus_account_id,
        pl_account_id: form.pl_account_id || null,
        remarks: form.remarks,
        lines: lines.map((l) => ({ asset_id: l.asset_id, revalued_value: Number(l.revalued) || 0 })),
        post: postIt,
      };
      const res = await faFetch<{ data: FaRevaluation }>(form.id ? `/api/fixed-assets/revaluations/${form.id}` : "/api/fixed-assets/revaluations", {
        method: form.id ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      const r = res.data;
      if (r.status === "POSTED") {
        const change = Number(r.total_change) || 0;
        setMessage({
          tone: "ok",
          text: `${r.revaluation_no} posted (${r.journal_entry_no}): ${r.asset_count} asset${r.asset_count === 1 ? "" : "s"} revalued, net ${change >= 0 ? "increase" : "decrease"} of ${money.precise(Math.abs(change))}.`,
        });
        reset();
      } else {
        setMessage({ tone: "ok", text: `Draft ${r.revaluation_no} saved.` });
        loadInto(r);
      }
      await loadHistory();
      reloadNextNo();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not save the revaluation." });
    } finally {
      setSaving(false);
    }
  };

  const loadInto = (r: FaRevaluation) => {
    setForm({
      id: r.id,
      revaluation_no: r.revaluation_no,
      status: r.status,
      revaluation_date: r.revaluation_date,
      method: r.method,
      surplus_account_id: r.surplus_account_id ?? "",
      surplus_account_label: r.surplus_account_label ?? "",
      pl_account_id: r.pl_account_id ?? "",
      pl_account_label: r.pl_account_label ?? "",
      remarks: r.remarks ?? "",
      journal_entry_no: r.journal_entry_no ?? "",
    });
    setLines(
      (r.lines ?? []).map((l) => ({
        asset_id: l.asset_id,
        asset_no: l.asset_no,
        asset_name: l.asset_name,
        category_name: l.category_name,
        category_icon: l.category_icon,
        book_value: l.book_value,
        revalued: String(l.revalued_value),
        checked: true,
      })),
    );
    if (r.status === "POSTED") {
      setPreview(
        new Map(
          (r.lines ?? []).map((l) => [
            l.asset_id,
            {
              asset_id: l.asset_id,
              book_value: l.book_value,
              revalued_value: l.revalued_value,
              change_amount: l.change_amount,
              to_surplus: l.to_surplus,
              from_surplus: l.from_surplus,
              to_pl: l.to_pl,
              pl_reversed: l.pl_reversed,
              reserve_before: 0,
              months_remaining: l.months_remaining,
            },
          ]),
        ),
      );
    }
    setErrors({});
  };

  const open = async (row: FaRevaluation) => {
    try {
      const res = await faFetch<{ data: FaRevaluation }>(`/api/fixed-assets/revaluations/${row.id}`);
      loadInto(res.data);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not open the revaluation." });
    }
  };

  const runPending = async () => {
    if (!pending) return;
    const p = pending;
    setPending(null);
    if (p.kind === "post") {
      await submit(true);
      return;
    }
    const row = p.row;
    if (!row) return;
    setSaving(true);
    try {
      if (p.kind === "post-row") {
        const res = await faFetch<{ data: FaRevaluation }>(`/api/fixed-assets/revaluations/${row.id}/post`, { method: "POST" });
        setMessage({ tone: "ok", text: `${res.data.revaluation_no} posted (${res.data.journal_entry_no}).` });
      } else {
        await faFetch(`/api/fixed-assets/revaluations/${row.id}`, { method: "DELETE" });
        setMessage({ tone: "ok", text: `Draft ${row.revaluation_no} deleted.` });
      }
      if (form.id === row.id) reset();
      await loadHistory();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Something went wrong." });
    } finally {
      setSaving(false);
    }
  };

  const surplusLabel = totals.change >= 0 ? "Revaluation Surplus" : "Revaluation Deficit";
  const existingIds = useMemo(() => new Set(lines.map((l) => l.asset_id)), [lines]);

  /* ---------------------------------------------------------------- render */
  return (
    <div className="space-y-4 pb-2">
      <Breadcrumbs items={[{ label: "Fixed Assets", href: `/${slug}/${FA_BASE}` }, { label: "Revaluation" }]} />

      {/* Header */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-3.5">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900">
            <Icon icon="tabler:chart-bar" className="text-3xl" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">Revaluation</h1>
              {form.id && (
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS_STYLES[form.status] ?? ""}`}>
                  {form.status === "POSTED" ? "Posted" : "Draft"} · {form.revaluation_no}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">Update the carrying value of fixed assets to their current fair value.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => historyRef.current?.scrollIntoView({ behavior: "smooth" })} className={btnSecondary}>
            <Icon icon="tabler:history" className="text-emerald-600" />
            Revaluation History
          </button>
          {form.id && (
            <button type="button" onClick={reset} className={btnPrimary}>
              <Icon icon="tabler:plus" />
              New Revaluation
            </button>
          )}
        </div>
      </div>

      {message && (
        <div
          className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${
            message.tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-700"
          }`}
        >
          {message.text}
          <button type="button" onClick={() => setMessage(null)} title="Dismiss">
            <Icon icon="tabler:x" />
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard tone={KPI_TONE_ORDER[0]} icon="tabler:stack-2" label="Assets Selected" value={String(lines.length)} />
        <KpiCard tone={KPI_TONE_ORDER[1]} icon="tabler:trending-up" label="Total Book Value" value={money.precise(totals.book)} />
        <KpiCard tone={KPI_TONE_ORDER[2]} icon="tabler:scale" label="Total Revalued Value" value={money.precise(totals.revalued)} />
        <KpiCard
          tone={KPI_TONE_ORDER[3]}
          icon="tabler:chart-bar"
          label={surplusLabel}
          value={money.precise(Math.abs(totals.change))}
          aside={totals.toPl > 0 ? { text: `${money.precise(totals.toPl)} to P&L`, tone: "warn" } : totals.plReversed > 0 ? { text: `${money.precise(totals.plReversed)} loss reversed`, tone: "good" } : undefined}
        />
      </div>

      {/* Details */}
      <SectionCard icon="tabler:file-description" title="Revaluation Details">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <Field label="Revaluation Date" required error={errors.revaluation_date}>
            <DatePicker
              value={form.revaluation_date ? parseISO(form.revaluation_date) : undefined}
              containerClassName="text-sm"
              disabled={readOnly}
              onChange={(d) => set("revaluation_date", d ? format(d, "yyyy-MM-dd") : "")}
            />
          </Field>
          <Field label="Reference No.">
            <input
              disabled
              value={form.revaluation_no}
              placeholder={nextNo ? `Auto: ${nextNo}` : "Auto-generated on save"}
              className={`${inputClass} placeholder:font-semibold placeholder:text-emerald-700`}
            />
          </Field>
          <Field label="Revaluation Method" required>
            <FaSelect
              value={form.method}
              disabled={readOnly}
              onChange={(v) => set("method", v as FaRevaluationMethod)}
              options={(Object.keys(FA_REVALUATION_METHOD_LABELS) as FaRevaluationMethod[]).map((m) => ({ value: m, label: FA_REVALUATION_METHOD_LABELS[m] }))}
            />
          </Field>
          <Field label="Posted To" required error={errors.surplus_account_id}>
            <button
              type="button"
              disabled={readOnly}
              onClick={() => setPicker("surplus")}
              title="Revaluation surplus account (equity)"
              className={`${inputClass} flex items-center justify-between gap-2 text-left ${errors.surplus_account_id ? "border-rose-400" : ""}`}
            >
              <span className={`truncate ${form.surplus_account_label ? "" : "text-slate-400"}`}>{form.surplus_account_label || "Revaluation Surplus (Equity)"}</span>
              <Icon icon="tabler:chevron-down" className="shrink-0 text-slate-400" />
            </button>
          </Field>
          <Field label="Remarks">
            <input value={form.remarks} disabled={readOnly} onChange={(e) => set("remarks", e.target.value)} placeholder="e.g. Year-end revaluation – office equipment" className={inputClass} />
          </Field>

          {(needsPl || form.pl_account_id) && (
            <Field label="Profit & Loss Account" className="sm:col-span-2">
              <button
                type="button"
                disabled={readOnly}
                onClick={() => setPicker("pl")}
                className={`${inputClass} flex items-center justify-between gap-2 text-left`}
              >
                <span className={`truncate ${form.pl_account_label ? "" : "text-slate-400"}`}>{form.pl_account_label || "Category Disposal Loss / Gain account"}</span>
                <Icon icon="tabler:chevron-down" className="shrink-0 text-slate-400" />
              </button>
              <p className="mt-1 text-[11px] text-slate-500">
                Decreases beyond an asset&apos;s surplus go to profit &amp; loss (and later increases reverse them first). Leave empty to use each category&apos;s Disposal
                Loss / Gain account.
              </p>
            </Field>
          )}
          {form.method === "INDEXATION" && !readOnly && (
            <Field label="Index Change (%)" className="sm:col-span-2">
              <div className="flex gap-2">
                <input inputMode="decimal" value={indexPercent} onChange={(e) => setIndexPercent(e.target.value.replace(/[^0-9.-]/g, ""))} placeholder="e.g. 5 or -3" className={inputClass} />
                <button type="button" disabled={!checkedCount || indexPercent === ""} onClick={applyIndex} className={btnSecondary}>
                  <Icon icon="tabler:percentage" className="text-emerald-600" />
                  Apply to {checkedCount} selected
                </button>
              </div>
            </Field>
          )}
          {posted && form.journal_entry_no && (
            <Field label="Journal">
              <p className="flex h-8 items-center text-sm font-semibold text-emerald-800 dark:text-emerald-400">{form.journal_entry_no}</p>
            </Field>
          )}
        </div>
      </SectionCard>

      {/* Lines */}
      <SectionCard
        icon="tabler:building-warehouse"
        title="Assets for Revaluation"
        bodyClassName="p-0"
        right={
          !readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPicker("assets")}
                className="flex h-9 items-center gap-2 rounded-lg border border-emerald-600 bg-white px-3 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:bg-slate-900 dark:text-emerald-300"
              >
                <Icon icon="tabler:plus" />
                Select Assets
              </button>
              <button type="button" onClick={() => fileRef.current?.click()} className={btnSecondary} title="Excel or CSV with the columns Asset No. and Revalued Value">
                <Icon icon="tabler:file-import" className="text-emerald-600" />
                Import
              </button>
              <button type="button" onClick={downloadTemplate} className={btnSecondary} title="Download a template (with the assets listed here)">
                <Icon icon="tabler:file-download" className="text-emerald-600" />
              </button>
              <button
                type="button"
                disabled={!checkedCount}
                onClick={removeChecked}
                className="flex h-9 items-center gap-2 rounded-lg border border-rose-300 bg-white px-3 text-sm font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-50 dark:bg-slate-900"
              >
                <Icon icon="tabler:trash" />
                Remove
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importFile(f);
                }}
              />
            </div>
          )
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr className="bg-slate-50 text-left text-[13px] font-semibold text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={allChecked}
                    disabled={!lines.length}
                    onChange={() => setLines((prev) => prev.map((l) => ({ ...l, checked: !allChecked })))}
                    className="h-4 w-4 accent-emerald-700"
                    aria-label="Select all"
                  />
                </th>
                <th className="px-3 py-3">Asset No.</th>
                <th className="px-3 py-3">Asset Description</th>
                <th className="px-3 py-3">Asset Category</th>
                <th className="px-3 py-3 text-right">Current Book Value</th>
                <th className="px-3 py-3 text-center">Revalued Value</th>
                <th className="px-3 py-3 text-right">Change</th>
                <th className="px-3 py-3 text-right">Change %</th>
                <th className="px-3 py-3">Posting</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-sm text-slate-400">
                    <Icon icon="tabler:building-warehouse" className="mx-auto mb-2 text-4xl text-slate-300" />
                    {readOnly ? "No assets on this revaluation." : "Use Select Assets or Import to add the assets to revalue."}
                  </td>
                </tr>
              ) : (
                lines.map((l) => {
                  const revalued = l.revalued === "" ? null : Number(l.revalued) || 0;
                  const change = revalued === null ? 0 : r2(revalued - l.book_value);
                  const p = preview.get(l.asset_id);
                  const parts = p
                    ? [
                        p.to_surplus > 0 ? `${money.precise(p.to_surplus)} to surplus` : "",
                        p.pl_reversed > 0 ? `${money.precise(p.pl_reversed)} P&L reversal` : "",
                        p.from_surplus > 0 ? `${money.precise(p.from_surplus)} from surplus` : "",
                        p.to_pl > 0 ? `${money.precise(p.to_pl)} to P&L` : "",
                      ].filter(Boolean)
                    : [];
                  return (
                    <tr key={l.asset_id} className={l.checked ? "bg-emerald-50/30 dark:bg-emerald-950/10" : ""}>
                      <td className="px-4 py-2.5">
                        <input type="checkbox" checked={l.checked} onChange={() => setLine(l.asset_id, { checked: !l.checked })} className="h-4 w-4 accent-emerald-700" />
                      </td>
                      <td className="px-3 py-2.5">
                        <Link href={`/${slug}/${FA_BASE}/assets/${l.asset_id}`} className="font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
                          {l.asset_no}
                        </Link>
                      </td>
                      <td className="max-w-[240px] truncate px-3 py-2.5 text-slate-800 dark:text-slate-200" title={l.asset_name}>
                        {l.asset_name}
                      </td>
                      <td className="px-3 py-2.5">
                        <CategoryChip name={l.category_name} icon={l.category_icon} />
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-900 dark:text-slate-100">{money.precise(l.book_value)}</td>
                      <td className="px-3 py-2 text-center">
                        <MoneyCell value={l.revalued} disabled={readOnly} invalid={Boolean(errors.lines) && l.revalued === ""} onChange={(v) => setLine(l.asset_id, { revalued: v })} />
                      </td>
                      <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${change > 0 ? "text-emerald-700" : change < 0 ? "text-rose-600" : "text-slate-400"}`}>
                        {revalued === null ? "—" : `${change < 0 ? "-" : ""}${money.precise(Math.abs(change))}`}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {revalued === null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span
                            className={`inline-flex rounded-md px-2 py-0.5 text-xs font-bold tabular-nums ${
                              change > 0 ? "bg-emerald-50 text-emerald-700" : change < 0 ? "bg-rose-50 text-rose-600" : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {pct(l.book_value, change).toFixed(2)}%
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] leading-tight text-slate-500">
                        {parts.length ? parts.map((t) => <span key={t} className="block whitespace-nowrap">{t}</span>) : "—"}
                        {p?.months_remaining != null && change !== 0 && <span className="block whitespace-nowrap text-slate-400">{p.months_remaining} months left</span>}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {errors.lines && <p className="border-t border-rose-100 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700">{errors.lines}</p>}
      </SectionCard>

      {/* Totals + actions */}
      <div className="sticky bottom-0 z-20 rounded-2xl border border-emerald-200 bg-emerald-50/95 px-5 py-4 shadow-[0_-4px_16px_-8px_rgba(15,23,42,0.15)] backdrop-blur dark:border-emerald-900 dark:bg-emerald-950/80">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
            {[
              ["Total Book Value", money.precise(totals.book), "text-slate-900 dark:text-white"],
              ["Total Revalued Value", money.precise(totals.revalued), "text-slate-900 dark:text-white"],
              [surplusLabel, money.precise(Math.abs(totals.change)), totals.change >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-rose-600"],
            ].map(([label, value, tone], i) => (
              <div key={label} className={`${i ? "border-l border-emerald-200 pl-8 dark:border-emerald-900" : ""}`}>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-400">{label}</p>
                <p className={`text-xl font-bold tabular-nums ${tone}`}>{value}</p>
              </div>
            ))}
          </div>
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={saving} onClick={() => void submit(false)} className={`${btnSecondary} h-11 px-5`}>
                <Icon icon={saving ? "tabler:loader-2" : "tabler:device-floppy"} className={saving ? "animate-spin" : "text-emerald-600"} />
                Save as Draft
              </button>
              {access.canPost && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => validate() && setPending({ kind: "post" })}
                  className="flex h-11 items-center gap-2 rounded-lg bg-emerald-800 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-900 disabled:opacity-60"
                >
                  <Icon icon="tabler:circle-check" className="text-lg" />
                  Post Revaluation
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* History */}
      <section ref={historyRef}>
        <SectionCard
          icon="tabler:history"
          title="Revaluation History"
          bodyClassName="p-0"
          right={
            <div className="relative w-64">
              <Icon icon="tabler:search" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} placeholder="Search no., asset or remarks..." className={`${inputClass} pl-8`} />
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
                  <th className="px-4 py-2.5">Reference</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Method</th>
                  <th className="px-3 py-2.5 text-right">Assets</th>
                  <th className="px-3 py-2.5 text-right">Book Value</th>
                  <th className="px-3 py-2.5 text-right">Revalued Value</th>
                  <th className="px-3 py-2.5 text-right">Change</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Journal</th>
                  <th className="px-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {historyLoading && history.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-slate-400">
                      Loading...
                    </td>
                  </tr>
                ) : history.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-slate-400">
                      No revaluations yet.
                    </td>
                  </tr>
                ) : (
                  history.map((h) => (
                    <tr key={h.id} className={form.id === h.id ? "bg-emerald-50/60 dark:bg-emerald-950/20" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"}>
                      <td className="px-4 py-2.5">
                        <button type="button" onClick={() => void open(h)} className="font-semibold text-emerald-800 hover:underline dark:text-emerald-400">
                          {h.revaluation_no}
                        </button>
                        {h.remarks && <span className="block max-w-[220px] truncate text-xs text-slate-500">{h.remarks}</span>}
                      </td>
                      <td className="px-3 py-2.5">{formatDate(h.revaluation_date)}</td>
                      <td className="px-3 py-2.5 text-xs">{FA_REVALUATION_METHOD_LABELS[h.method] ?? h.method}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{h.asset_count}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money.precise(h.total_book_value)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{money.precise(h.total_revalued_value)}</td>
                      <td className={`px-3 py-2.5 text-right font-semibold tabular-nums ${h.total_change >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
                        {h.total_change < 0 ? "-" : ""}
                        {money.precise(Math.abs(h.total_change))}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS_STYLES[h.status] ?? ""}`}>{h.status === "POSTED" ? "Posted" : "Draft"}</span>
                      </td>
                      <td className="px-3 py-2.5 text-xs">{h.journal_entry_no ?? "—"}</td>
                      <td className="px-3 py-2.5">
                        <div className="flex justify-end gap-1">
                          <button type="button" onClick={() => void open(h)} title={h.status === "DRAFT" ? "Open draft" : "View"} className="rounded-md p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700">
                            <Icon icon={h.status === "DRAFT" ? "tabler:edit" : "tabler:eye"} className="text-lg" />
                          </button>
                          {h.status === "DRAFT" && access.canPost && (
                            <button type="button" onClick={() => setPending({ kind: "post-row", row: h })} title="Post" className="rounded-md p-1.5 text-slate-500 hover:bg-emerald-50 hover:text-emerald-700">
                              <Icon icon="tabler:send" className="text-lg" />
                            </button>
                          )}
                          {h.status === "DRAFT" && access.canDelete && (
                            <button type="button" onClick={() => setPending({ kind: "delete", row: h })} title="Delete draft" className="rounded-md p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600">
                              <Icon icon="tabler:trash" className="text-lg" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </SectionCard>
      </section>

      <AssetMultiSelectModal open={picker === "assets"} onClose={() => setPicker(null)} onSelect={(rows) => void pickAssets(rows)} existing={existingIds} money={money} />

      {(picker === "surplus" || picker === "pl") && (
        <GLAccountLookupModal
          open
          onClose={() => setPicker(null)}
          onSelect={(a: GLAccountLookupRecord) => {
            const label = [a.code, a.name].filter(Boolean).join(" – ");
            if (picker === "surplus") {
              set("surplus_account_id", a.id);
              set("surplus_account_label", label);
            } else {
              set("pl_account_id", a.id);
              set("pl_account_label", label);
            }
            setPicker(null);
          }}
        />
      )}

      <ConfirmModal
        open={pending !== null}
        tone={pending?.kind === "delete" ? "danger" : "primary"}
        busy={saving}
        title={pending?.kind === "delete" ? "Delete draft revaluation?" : "Post revaluation?"}
        confirmLabel={pending?.kind === "delete" ? "Delete" : "Post Revaluation"}
        message={
          pending?.kind === "delete" ? (
            <>Draft {pending.row?.revaluation_no} will be deleted.</>
          ) : pending?.kind === "post-row" ? (
            <>
              {pending.row?.revaluation_no} will be posted to the G/L with today&apos;s book values and the assets&apos; carrying values updated. This cannot be undone.
            </>
          ) : (
            <>
              {lines.length} asset{lines.length === 1 ? "" : "s"} will be revalued from {money.precise(totals.book)} to {money.precise(totals.revalued)} and a journal posted on{" "}
              {formatDate(form.revaluation_date)}. Depreciation continues from the new values. This cannot be undone.
            </>
          )
        }
        onConfirm={() => void runPending()}
        onClose={() => setPending(null)}
      />
    </div>
  );
}
