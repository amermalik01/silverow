// app/components/fixed-assets/depreciation/DepreciationView.tsx
// Monthly depreciation: schedule for the period, run summary, journal preview,
// draft / run / post to the G/L, and the run history.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { KpiCard } from "@/app/components/dashboard/dashboardUi";
import { KPI_TONE_ORDER } from "@/app/components/shared/kpiTones";
import { DatePicker } from "@/components/ui/date-picker";
import type { FaDepreciationMethod, FaDepreciationRun, FaDepreciationSchedule } from "@/types/fixed-asset";
import { FA_METHOD_LABELS } from "@/types/fixed-asset";

import {
  ConfirmModal,
  FA_BASE,
  FaSelect,
  btnPrimary,
  btnSecondary,
  categoryIcon,
  faFetch,
  formatDate,
  inputClass,
  labelClass,
  makeFaMoney,
} from "../faUi";
import { useFaLookups } from "../hooks/useFaLookups";
import { useFaAccess } from "../hooks/useFaAccess";
import { JournalPreviewCard, LineStateBadge, RunHistoryCard, RunSummaryCard, monthLabel, type RunOptions } from "./depreciationParts";

const PAGE_SIZE = 25;

const thisMonth = () => format(new Date(), "yyyy-MM");

type Filters = { period: string; categoryId: string; locationId: string; method: string; search: string; show: "due" | "due_only" | "posted" | "all" };

type Pending = { kind: "draft" | "run" | "post" | "delete"; run?: FaDepreciationRun } | null;

export default function DepreciationView({ slug }: { slug: string }) {
  const { categories, locations } = useFaLookups();
  const access = useFaAccess();

  const [draft, setDraft] = useState<Filters>({ period: thisMonth(), categoryId: "", locationId: "", method: "", search: "", show: "due" });
  const [filters, setFilters] = useState<Filters>(draft);
  const [data, setData] = useState<FaDepreciationSchedule | null>(null);
  const [runs, setRuns] = useState<FaDepreciationRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [page, setPage] = useState(1);
  const [postingDate, setPostingDate] = useState("");
  const [notes, setNotes] = useState("");
  const [options, setOptions] = useState<RunOptions>({ validate: true, preview: true, postToGl: true });
  /* Without the Post permission a run can only be saved as a draft */
  const runOptions: RunOptions = { ...options, postToGl: options.postToGl && access.canPost };
  const [pending, setPending] = useState<Pending>(null);

  const money = useMemo(() => makeFaMoney(data?.currencyCode ?? "GBP"), [data?.currencyCode]);

  /* ---------------- load ---------------- */

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams({ period: filters.period, show: filters.show });
      if (filters.categoryId) q.set("categoryId", filters.categoryId);
      if (filters.locationId) q.set("locationId", filters.locationId);
      if (filters.method) q.set("method", filters.method);
      if (filters.search.trim()) q.set("search", filters.search.trim());
      const [schedule, history] = await Promise.all([
        faFetch<{ data: FaDepreciationSchedule }>(`/api/fixed-assets/depreciation?${q}`),
        faFetch<{ data: FaDepreciationRun[] }>("/api/fixed-assets/depreciation/runs").catch(() => ({ data: [] as FaDepreciationRun[] })),
      ]);
      setData(schedule.data);
      setRuns(history.data);
      setPostingDate(schedule.data.run?.posting_date ?? "");
      setNotes(schedule.data.run?.notes ?? "");
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error ? e.message : "Unable to load depreciation." });
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void load();
    setPage(1);
  }, [load]);

  const applyFilters = (next?: Partial<Filters>) => {
    const merged = { ...draft, ...next };
    setDraft(merged);
    setFilters(merged);
  };

  /* ---------------- state ---------------- */

  /* The month's draft (if any) and its posted runs: assets added after a run are posted in a further run */
  const run = data?.run ?? null;
  const postedRuns = useMemo(() => data?.postedRuns ?? [], [data]);
  const partPosted = postedRuns.length > 0;
  /** Every asset due this month is posted */
  const posted = partPosted && !run && (data?.summary.dueCount ?? 0) === 0;
  const lines = data?.lines ?? [];
  const pages = Math.max(1, Math.ceil(lines.length / PAGE_SIZE));
  const shown = lines.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const filtered = Boolean(filters.categoryId || filters.locationId || filters.method || filters.search.trim());

  const checks = useMemo(() => {
    if (!data) return [];
    const list: { ok: boolean; text: string }[] = [];
    for (const r of postedRuns) {
      list.push({ ok: true, text: `${r.run_no} posted (${r.journal_entry_no ?? "—"}): ${money.precise(r.total_amount)} on ${r.asset_count} asset(s).` });
    }
    if (partPosted) {
      list.push(
        data.summary.dueCount > 0
          ? { ok: true, text: `${data.summary.dueCount} asset(s) still due: a further run posts only these.` }
          : { ok: true, text: `Every asset due in ${data.period.label} is posted.` },
      );
    } else {
      list.push({ ok: data.summary.dueCount > 0, text: data.summary.dueCount > 0 ? `${data.summary.dueCount} asset(s) due this month.` : "No assets are due this month." });
    }
    if (data.summary.behindCount > 0) {
      list.push({
        ok: false,
        text: `${data.summary.behindCount} asset(s) are behind: run ${monthLabel(data.summary.behindFrom)} first. They are left out of this run.`,
      });
    }
    if (data.missingAccounts.length) {
      list.push({ ok: false, text: `Set the depreciation accounts on: ${data.missingAccounts.join(", ")} (Setup › Fixed Assets).` });
    } else if (!posted && data.summary.dueCount > 0) {
      list.push({ ok: true, text: "G/L accounts are set for every category." });
    }
    if (filtered && !posted) list.push({ ok: true, text: "Filters only change this view: a run always covers every due asset." });
    return list;
  }, [data, posted, postedRuns, partPosted, filtered, money]);

  const blocked = Boolean(data && (data.missingAccounts.length > 0 || data.summary.dueCount === 0));

  /* ---------------- actions ---------------- */

  const runAction = async () => {
    if (!pending || !data) return;
    setBusy(true);
    setMessage(null);
    try {
      if (pending.kind === "delete" && pending.run) {
        await faFetch(`/api/fixed-assets/depreciation/runs/${pending.run.id}`, { method: "DELETE" });
        setMessage({ tone: "ok", text: `Draft ${pending.run.run_no} deleted.` });
      } else if (pending.kind === "post" && run) {
        // A changed posting date or note is saved into the draft first (the draft is recalculated)
        const changed = (postingDate && postingDate !== run.posting_date) || (notes || "") !== (run.notes || "");
        const res = changed
          ? await faFetch<{ data: FaDepreciationRun }>("/api/fixed-assets/depreciation/runs", {
              method: "POST",
              body: JSON.stringify({ period: filters.period, posting_date: postingDate || undefined, notes, post: true }),
            })
          : await faFetch<{ data: FaDepreciationRun }>(`/api/fixed-assets/depreciation/runs/${run.id}/post`, { method: "POST" });
        setMessage({ tone: "ok", text: `${res.data.run_no} posted to the G/L as ${res.data.journal_entry_no}.` });
      } else {
        const post = pending.kind === "run" && runOptions.postToGl;
        const res = await faFetch<{ data: FaDepreciationRun }>("/api/fixed-assets/depreciation/runs", {
          method: "POST",
          body: JSON.stringify({ period: filters.period, posting_date: postingDate || undefined, notes, post }),
        });
        setMessage({
          tone: "ok",
          text: post
            ? `Depreciation for ${data.period.label} posted (${res.data.journal_entry_no}): ${money.precise(res.data.total_amount)} on ${res.data.asset_count} assets.`
            : `Draft ${res.data.run_no} saved: ${money.precise(res.data.total_amount)} on ${res.data.asset_count} assets.`,
        });
      }
    } catch (e) {
      const text = e instanceof Error ? e.message : "Something went wrong.";
      setMessage({ tone: "error", text: pending.kind === "run" && runOptions.postToGl ? `${text} (A draft may have been saved; you can post it once fixed.)` : text });
    } finally {
      setBusy(false);
      setPending(null);
      await load();
    }
  };

  const exportCsv = () => {
    if (!data) return;
    const head = ["Asset No.", "Asset Name", "Category", "Location", "Method", "Cost", "Life (Yrs)", "Residual", "Monthly", "Accumulated", "NBV", "Last Run", "Next Run", "Status"];
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = data.lines.map((l) =>
      [
        l.asset_no,
        l.name,
        l.category_name,
        l.location_name,
        FA_METHOD_LABELS[l.method],
        l.purchase_cost.toFixed(2),
        l.useful_life_years,
        l.residual_value.toFixed(2),
        l.amount.toFixed(2),
        l.accumulated_after.toFixed(2),
        l.closing_nbv.toFixed(2),
        l.last_run ?? "",
        l.next_run ?? "",
        l.state,
      ]
        .map(esc)
        .join(","),
    );
    const blob = new Blob([`\uFEFF${[head.join(","), ...rows].join("\n")}`], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `depreciation-${filters.period}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /* ---------------- render ---------------- */

  const s = data?.summary;
  const kpis = [
    {
      label: "Assets Due This Month",
      icon: "tabler:calendar-due",
      value: s ? s.dueCount.toLocaleString("en-GB") : "—",
      aside: s && s.behindCount > 0 ? { text: `${s.behindCount} behind`, hint: `from ${monthLabel(s.behindFrom)}`, tone: "bad" as const } : undefined,
    },
    {
      label: "Monthly Depreciation",
      icon: "tabler:trending-down",
      value: s ? money.full(s.postedAmount + s.dueAmount) : "—",
      aside: s
        ? {
            text: posted ? "Posted" : partPosted ? `${money.full(s.postedAmount)} posted` : run ? "Draft" : "Not run",
            hint: partPosted && !posted ? `${money.full(s.dueAmount)} due` : undefined,
            tone: posted ? ("good" as const) : ("warn" as const),
          }
        : undefined,
    },
    { label: "Accumulated Depreciation", icon: "tabler:stack-2", value: s ? money.full(s.accumulated) : "—" },
    { label: "Net Book Value", icon: "tabler:scale", value: s ? money.full(s.nbv) : "—" },
  ];

  const confirmText: Record<NonNullable<Pending>["kind"], { title: string; label: string; body: string }> = {
    draft: {
      title: "Save draft run?",
      label: "Save Draft",
      body: `A draft run for ${data?.period.label ?? ""} will be saved with ${s?.dueCount ?? 0} assets (${money.precise(s?.dueAmount ?? 0)}). Nothing is posted yet.`,
    },
    run: {
      title: runOptions.postToGl ? "Run and post depreciation?" : "Run depreciation?",
      label: runOptions.postToGl ? "Run & Post" : "Run",
      body: runOptions.postToGl
        ? `${money.precise(s?.dueAmount ?? 0)} of depreciation on ${s?.dueCount ?? 0} assets will be posted to the G/L for ${data?.period.label ?? ""}.${
            partPosted ? ` Assets already posted this month (${s?.postedCount ?? 0}) are left out.` : ""
          } Each asset is depreciated once a month.`
        : `A draft run for ${data?.period.label ?? ""} will be created. Post it from "Post Journal" when it is checked.`,
    },
    post: {
      title: "Post journal?",
      label: "Post Journal",
      body: `Draft ${run?.run_no ?? ""} will be posted to the G/L dated ${formatDate(postingDate || run?.posting_date)}. Amounts are recalculated from the assets as they are now.`,
    },
    delete: { title: "Delete draft run?", label: "Delete", body: `Draft ${pending?.run?.run_no ?? ""} will be deleted.` },
  };

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Fixed Assets", href: `/${slug}/${FA_BASE}` }, { label: "Depreciation" }]} />

      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">Depreciation</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Monthly depreciation schedule, runs and G/L posting.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={exportCsv} disabled={!data || lines.length === 0} className={btnSecondary}>
            <Icon icon="tabler:file-export" className="text-emerald-600" />
            Export
          </button>
          <button type="button" onClick={() => void load()} disabled={loading} className={btnSecondary} title="Recalculate the schedule and journal preview">
            <Icon icon={loading ? "tabler:loader-2" : "tabler:eye"} className={`text-emerald-600 ${loading ? "animate-spin" : ""}`} />
            Preview Run
          </button>
          <button
            type="button"
            onClick={() => setPending({ kind: "draft" })}
            disabled={busy || !data || posted || blocked || !access.canCreate}
            className={btnSecondary}
            title={posted ? "Every due asset is posted" : run ? "Recalculate and replace the draft" : partPosted ? "Save a draft of a further run for the assets still due" : "Save a draft run"}
          >
            <Icon icon="tabler:device-floppy" className="text-emerald-600" />
            Save Draft
          </button>
          <button
            type="button"
            onClick={() => setPending({ kind: "post" })}
            disabled={busy || !run || posted || Boolean(data?.missingAccounts.length) || !access.canPost}
            className={btnSecondary}
            title={!run ? "Save a draft first" : "Post the draft run to the G/L"}
          >
            <Icon icon="tabler:send" className="text-emerald-600" />
            Post Journal
          </button>
          <button
            type="button"
            onClick={() => setPending({ kind: "run" })}
            disabled={busy || !data || posted || blocked || !access.canCreate}
            className={btnPrimary}
            title={partPosted && !posted ? "Run the assets still due this month" : undefined}
          >
            <Icon icon="tabler:player-play" />
            {partPosted && !posted ? "Run Remaining" : "Run Depreciation"}
          </button>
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
        {kpis.map((k, i) => (
          <KpiCard
            key={k.label}
            tone={KPI_TONE_ORDER[i % KPI_TONE_ORDER.length]}
            icon={k.icon}
            label={k.label}
            value={k.value}
            aside={k.aside}
            loading={!data}
            refreshing={Boolean(data) && loading}
          />
        ))}
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          applyFilters();
        }}
        className="grid grid-cols-1 items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:grid-cols-3 xl:grid-cols-[150px_1fr_1fr_1fr_1.5fr_150px_auto]"
      >
        <div>
          <label className={labelClass}>Period</label>
          <input
            type="month"
            value={draft.period}
            max={thisMonth()}
            onChange={(e) => e.target.value && applyFilters({ period: e.target.value })}
            className={inputClass}
          />
        </div>
        <div>
          <label className={labelClass}>Category</label>
          <FaSelect
            value={draft.categoryId}
            onChange={(v) => setDraft((d) => ({ ...d, categoryId: v }))}
            placeholder="All Categories"
            options={categories.map((c) => ({ value: c.id, label: c.name }))}
          />
        </div>
        <div>
          <label className={labelClass}>Location</label>
          <FaSelect
            value={draft.locationId}
            onChange={(v) => setDraft((d) => ({ ...d, locationId: v }))}
            placeholder="All Locations"
            options={locations.map((l) => ({ value: l.id, label: l.name }))}
          />
        </div>
        <div>
          <label className={labelClass}>Method</label>
          <FaSelect
            value={draft.method}
            onChange={(v) => setDraft((d) => ({ ...d, method: v }))}
            placeholder="All Methods"
            options={(["STRAIGHT_LINE", "REDUCING_BALANCE"] as FaDepreciationMethod[]).map((m) => ({ value: m, label: FA_METHOD_LABELS[m] }))}
          />
        </div>
        <div>
          <label className={labelClass}>Search</label>
          <div className="relative">
            <Icon icon="tabler:search" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={draft.search} onChange={(e) => setDraft((d) => ({ ...d, search: e.target.value }))} placeholder="Asset no. or name" className={`${inputClass} pl-8`} />
          </div>
        </div>
        <div>
          <label className={labelClass}>Show</label>
          <FaSelect
            value={draft.show}
            onChange={(v) => applyFilters({ show: v as Filters["show"] })}
            options={[
              { value: "due", label: "Due & Posted" },
              { value: "due_only", label: "Due Only" },
              { value: "posted", label: "Posted Only" },
              { value: "all", label: "All Assets" },
            ]}
          />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={`${btnPrimary} h-8`}>
            <Icon icon="tabler:filter" />
            Apply
          </button>
          <button
            type="button"
            onClick={() => applyFilters({ categoryId: "", locationId: "", method: "", search: "", show: "due" })}
            className={`${btnSecondary} h-8`}
            title="Reset filters"
          >
            <Icon icon="tabler:refresh" className="text-emerald-600" />
          </button>
        </div>
      </form>

      {s && s.behindCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
          <span className="flex items-center gap-2">
            <Icon icon="tabler:alert-triangle" className="shrink-0" />
            {s.behindCount} asset(s) haven&apos;t been depreciated for {monthLabel(s.behindFrom)}. Run the months in order so none is skipped.
          </span>
          {s.behindFrom && (
            <button type="button" onClick={() => applyFilters({ period: s.behindFrom as string })} className="font-semibold underline">
              Open {monthLabel(s.behindFrom)}
            </button>
          )}
        </div>
      )}

      {partPosted && data && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
            posted ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"
          }`}
        >
          <Icon icon={posted ? "tabler:circle-check" : "tabler:alert-triangle"} className="mt-0.5 shrink-0" />
          <div>
            {postedRuns.map((r) => (
              <p key={r.id}>
                {data.period.label}: {r.run_no} posted on {formatDate(r.posting_date)} as journal {r.journal_entry_no} ({money.precise(r.total_amount)},{" "}
                {r.asset_count} asset{r.asset_count === 1 ? "" : "s"}).
              </p>
            ))}
            {!posted && data.summary.dueCount > 0 && (
              <p className="font-semibold">
                {data.summary.dueCount} asset{data.summary.dueCount === 1 ? " is" : "s are"} still due ({money.precise(data.summary.dueAmount)}). Use{" "}
                {run ? "Post Journal" : "Run Remaining"} to post {data.summary.dueCount === 1 ? "it" : "them"}; posted assets are left out.
              </p>
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* SCHEDULE */}
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 xl:col-span-9">
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
              <Icon icon="tabler:calendar-stats" className="text-2xl text-emerald-600" />
              Depreciation Schedule · {data?.period.label ?? monthLabel(filters.period)}
              <span className="font-semibold text-slate-500">({lines.length})</span>
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-sm">
              <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-2">Asset</th>
                  <th className="px-3 py-2">Method</th>
                  <th className="px-3 py-2 text-right">Cost</th>
                  <th className="px-3 py-2 text-right">Life</th>
                  <th className="px-3 py-2 text-right">Residual</th>
                  <th className="px-3 py-2 text-right">Monthly</th>
                  <th className="px-3 py-2 text-right" title="After this month">
                    Accumulated
                  </th>
                  <th className="px-3 py-2 text-right" title="After this month">
                    NBV
                  </th>
                  <th className="px-3 py-2">Last Run</th>
                  <th className="px-3 py-2">Next Run</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-center">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading && !data ? (
                  <tr>
                    <td colSpan={12} className="py-12 text-center text-slate-400">
                      Loading...
                    </td>
                  </tr>
                ) : shown.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-12 text-center text-slate-400">
                      {filters.show === "due"
                        ? "No assets are due or posted for this month."
                        : filters.show === "due_only"
                          ? "No assets are still due for this month."
                          : filters.show === "posted"
                            ? "No assets are posted for this month yet."
                            : "No depreciable assets found."}
                    </td>
                  </tr>
                ) : (
                  shown.map((l, i) => (
                    <tr key={l.asset_id} className={`${i % 2 ? "bg-slate-50/60 dark:bg-slate-800/20" : ""} hover:bg-emerald-50/40 dark:hover:bg-slate-800/40`}>
                      <td className="px-4 py-2">
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40">
                            {l.image_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={l.image_url} alt="" className="h-full w-full object-cover" />
                            ) : (
                              <Icon icon={categoryIcon(l.category_name)} className="text-lg" />
                            )}
                          </span>
                          <span className="min-w-0">
                            <span className="block font-semibold text-emerald-800 dark:text-emerald-400">{l.asset_no}</span>
                            <span className="block max-w-[220px] truncate text-xs text-slate-500" title={l.name}>
                              {l.name}
                              {l.category_name ? ` · ${l.category_name}` : ""}
                            </span>
                          </span>
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-700 dark:text-slate-300">{FA_METHOD_LABELS[l.method]}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money.precise(l.purchase_cost)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{l.useful_life_years} yrs</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money.precise(l.residual_value)}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{l.amount ? money.precise(l.amount) : "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money.precise(l.accumulated_after)}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{money.precise(l.closing_nbv)}</td>
                      <td className="px-3 py-2 text-xs">{formatDate(l.last_run)}</td>
                      <td className="px-3 py-2 text-xs">{formatDate(l.next_run)}</td>
                      <td className="px-3 py-2">
                        <LineStateBadge state={l.state} />
                      </td>
                      <td className="px-3 py-2 text-center">
                        <Link
                          href={`/${slug}/${FA_BASE}/assets/${l.asset_id}`}
                          title="Open asset"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-emerald-700 hover:bg-emerald-50"
                        >
                          <Icon icon="tabler:eye" />
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {lines.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 bg-slate-50 text-sm font-bold dark:border-slate-700 dark:bg-slate-800/40">
                  <tr>
                    <td className="px-4 py-2" colSpan={5}>
                      Total (all {lines.length} assets)
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{money.precise(lines.reduce((sum, l) => sum + (l.state === "DUE" || l.state === "POSTED" ? l.amount : 0), 0))}</td>
                    <td colSpan={6} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
          {pages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 text-xs text-slate-600 dark:border-slate-800">
              <span>
                {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, lines.length)} of {lines.length}
              </span>
              <span className="flex gap-1">
                <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className={`${btnSecondary} h-7 px-2`}>
                  <Icon icon="tabler:chevron-left" />
                </button>
                <button type="button" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className={`${btnSecondary} h-7 px-2`}>
                  <Icon icon="tabler:chevron-right" />
                </button>
              </span>
            </div>
          )}
        </section>

        {/* SIDE */}
        <div className="min-w-0 space-y-4 xl:col-span-3">
          <RunSummaryCard
            data={data}
            money={money}
            postingDate={postingDate}
            postingDateInput={
              <DatePicker
                disabled={posted}
                value={postingDate ? parseISO(postingDate) : data ? parseISO(data.period.end) : undefined}
                containerClassName="text-sm"
                onChange={(d) => setPostingDate(d ? format(d, "yyyy-MM-dd") : "")}
              />
            }
            notes={notes}
            onNotes={setNotes}
            options={options}
            onOptions={(o) => setOptions({ ...o, postToGl: o.postToGl && access.canPost })}
            canPost={access.canPost}
            checks={checks}
          />
          {options.preview && <JournalPreviewCard lines={data?.journalPreview ?? []} money={money} posted={posted} />}
          <RunHistoryCard
            runs={runs}
            money={money}
            currentPeriod={filters.period}
            onOpen={(period) => applyFilters({ period })}
            onDelete={access.canDelete ? (r) => setPending({ kind: "delete", run: r }) : undefined}
          />
        </div>
      </div>

      <ConfirmModal
        open={Boolean(pending)}
        title={pending ? confirmText[pending.kind].title : ""}
        message={pending ? confirmText[pending.kind].body : ""}
        confirmLabel={pending ? confirmText[pending.kind].label : "Confirm"}
        tone={pending?.kind === "delete" ? "danger" : "primary"}
        busy={busy}
        onConfirm={() => void runAction()}
        onClose={() => setPending(null)}
      />
    </div>
  );
}
