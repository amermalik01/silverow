// app/components/fixed-assets/disposals/AssetDisposalView.tsx
// Asset Disposal: sale, scrap, write-off, donation or trade-in with gain / loss,
// saved as a draft or posted to the G/L, and the disposal history.

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import CustomerLookupModal, { type CustomerLookupItem } from "@/app/components/shared/modals/CustomerLookupModal";
import GLAccountLookupModal, { type GLAccountLookupRecord } from "@/app/components/shared/modals/GLAccountLookupModal";
import { DatePicker } from "@/components/ui/date-picker";
import type { FaDisposal, FaDisposalPreview, FaDisposalType } from "@/types/fixed-asset";
import { FA_DISPOSAL_TYPE_LABELS } from "@/types/fixed-asset";

import { ConfirmModal, FA_BASE, FaSelect, Field, SectionCard, btnPrimary, btnSecondary, faFetch, formatDate, inputClass, makeFaMoney } from "../faUi";
import { useFaAsset, useFaCurrency, useNextNumber } from "../hooks/useFaAsset";
import AssetInfoCard from "../shared/AssetInfoCard";
import AssetLookupModal from "../shared/AssetLookupModal";
import { useFaAccess } from "../hooks/useFaAccess";

type FormState = {
  id: string;
  disposal_no: string;
  disposal_date: string;
  asset_id: string;
  asset_label: string;
  disposal_type: FaDisposalType;
  party_id: string;
  party_label: string;
  disposal_to_name: string;
  disposal_value: string;
  proceeds_account_id: string;
  proceeds_account_label: string;
  notes: string;
};

const blank = (): FormState => ({
  id: "",
  disposal_no: "",
  disposal_date: format(new Date(), "yyyy-MM-dd"),
  asset_id: "",
  asset_label: "",
  disposal_type: "SALE",
  party_id: "",
  party_label: "",
  disposal_to_name: "",
  disposal_value: "0",
  proceeds_account_id: "",
  proceeds_account_label: "",
  notes: "",
});

/** Types where the asset goes to a buyer / counterparty with a value. */
const WITH_VALUE: FaDisposalType[] = ["SALE", "TRADE_IN"];

const STATUS_STYLES: Record<FaDisposal["status"], string> = {
  DRAFT: "bg-amber-50 text-amber-700",
  POSTED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-slate-100 text-slate-500",
};

type Pending = { kind: "post-new" | "post" | "cancel"; disposal?: FaDisposal } | null;

export default function AssetDisposalView({ slug }: { slug: string }) {
  const searchParams = useSearchParams();
  const access = useFaAccess();
  const [form, setForm] = useState<FormState>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lookup, setLookup] = useState<"asset" | "customer" | "account" | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [preview, setPreview] = useState<FaDisposalPreview | null>(null);
  const [history, setHistory] = useState<FaDisposal[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historySearch, setHistorySearch] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const historyRef = useRef<HTMLElement>(null);

  const { asset, loading: assetLoading, reload: reloadAsset } = useFaAsset(form.asset_id);
  const currency = useFaCurrency();
  const money = useMemo(() => makeFaMoney(currency), [currency]);
  const { preview: nextNo, reload: reloadNextNo } = useNextNumber("disposal");

  useEffect(() => {
    const id = searchParams.get("assetId");
    if (id) setForm((f) => ({ ...f, asset_id: id }));
  }, [searchParams]);

  useEffect(() => {
    if (asset && !form.asset_label) setForm((f) => ({ ...f, asset_label: `${asset.asset_no} - ${asset.name}` }));
  }, [asset, form.asset_label]);

  /* Gain / loss at the entered value */
  const value = Math.max(0, Number(form.disposal_value) || 0);
  useEffect(() => {
    if (!form.asset_id) {
      setPreview(null);
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      faFetch<{ data: FaDisposalPreview }>(`/api/fixed-assets/disposals/preview?assetId=${form.asset_id}&value=${value}`)
        .then((r) => alive && setPreview(r.data))
        .catch(() => alive && setPreview(null));
    }, 250);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [form.asset_id, value, asset?.accumulated_depreciation]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const q = new URLSearchParams({ limit: "200" });
      if (historySearch.trim()) q.set("search", historySearch.trim());
      const res = await faFetch<{ data: FaDisposal[] }>(`/api/fixed-assets/disposals?${q}`);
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

  const set = <K extends keyof FormState>(key: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: v }));
    setErrors((e) => ({ ...e, [key]: "" }));
  };

  const editing = Boolean(form.id);
  const disposed = asset?.status === "DISPOSED" && !editing;
  const withValue = WITH_VALUE.includes(form.disposal_type);

  /* Depreciation not yet posted up to the month before the disposal: book value is out of date */
  const depreciationGap = useMemo(() => {
    if (!asset || asset.depreciation_method === "NONE" || asset.status !== "ACTIVE" || !form.disposal_date) return null;
    const d = parseISO(form.disposal_date);
    const prevMonthEnd = format(new Date(d.getFullYear(), d.getMonth(), 0), "yyyy-MM-dd");
    const startsBefore = asset.depreciation_start_date <= prevMonthEnd;
    if (!startsBefore) return null;
    if (asset.last_depreciation_date && asset.last_depreciation_date >= prevMonthEnd) return null;
    return prevMonthEnd;
  }, [asset, form.disposal_date]);

  const lateDate = Boolean(asset?.last_depreciation_date && form.disposal_date && form.disposal_date < asset.last_depreciation_date);

  const reset = () => {
    setForm(blank());
    setErrors({});
  };

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (!form.disposal_date) e.disposal_date = "Disposal Date is required.";
    if (!form.asset_id) e.asset_id = "Select the asset to dispose.";
    if (value > 0 && !form.proceeds_account_id) e.proceeds_account_id = "Select the account that receives the proceeds.";
    if (lateDate) e.disposal_date = `Depreciation is posted up to ${formatDate(asset?.last_depreciation_date)}; choose that date or later.`;
    setErrors(e);
    return !Object.values(e).some(Boolean);
  };

  const payload = (post: boolean) => ({
    disposal_date: form.disposal_date,
    asset_id: form.asset_id,
    disposal_type: form.disposal_type,
    disposal_to_party_id: withValue ? form.party_id || null : null,
    disposal_to_name: form.party_id && withValue ? null : form.disposal_to_name || null,
    disposal_value: value,
    proceeds_account_id: value > 0 ? form.proceeds_account_id || null : null,
    notes: form.notes,
    post,
  });

  const submit = async (post: boolean) => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await faFetch<{ data: FaDisposal }>(editing ? `/api/fixed-assets/disposals/${form.id}` : "/api/fixed-assets/disposals", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(payload(post)),
      });
      const d = res.data;
      setMessage({
        tone: "ok",
        text:
          d.status === "POSTED"
            ? `${d.disposal_no} posted (${d.journal_entry_no}). ${d.asset_no} is disposed with a ${Number(d.gain_loss) >= 0 ? "gain" : "loss"} of ${money.precise(Math.abs(Number(d.gain_loss) || 0))}.`
            : `Draft ${d.disposal_no} saved.`,
      });
      if (d.status === "POSTED") reset();
      else setForm((f) => ({ ...f, id: d.id, disposal_no: d.disposal_no }));
      await Promise.all([loadHistory(), reloadAsset()]);
      reloadNextNo();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not save the disposal." });
    } finally {
      setSaving(false);
    }
  };

  const openDraft = (d: FaDisposal) => {
    setForm({
      id: d.id,
      disposal_no: d.disposal_no,
      disposal_date: d.disposal_date,
      asset_id: d.asset_id,
      asset_label: `${d.asset_no} - ${d.asset_name}`,
      disposal_type: d.disposal_type,
      party_id: d.disposal_to_party_id ?? "",
      party_label: d.disposal_to_party_id ? (d.disposal_to_name ?? "") : "",
      disposal_to_name: d.disposal_to_party_id ? "" : (d.disposal_to_text ?? ""),
      disposal_value: String(d.disposal_value ?? 0),
      proceeds_account_id: d.proceeds_account_id ?? "",
      proceeds_account_label: d.proceeds_account_label ?? "",
      notes: d.notes ?? "",
    });
    setErrors({});
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const runPending = async () => {
    if (!pending) return;
    if (pending.kind === "post-new") {
      setPending(null);
      await submit(true);
      return;
    }
    const d = pending.disposal;
    if (!d) return;
    setSaving(true);
    try {
      if (pending.kind === "post") {
        const res = await faFetch<{ data: FaDisposal }>(`/api/fixed-assets/disposals/${d.id}/post`, { method: "POST" });
        setMessage({ tone: "ok", text: `${res.data.disposal_no} posted (${res.data.journal_entry_no}).` });
      } else {
        await faFetch(`/api/fixed-assets/disposals/${d.id}`, { method: "DELETE" });
        setMessage({ tone: "ok", text: `Draft ${d.disposal_no} cancelled.` });
      }
      if (form.id === d.id) reset();
      await Promise.all([loadHistory(), reloadAsset()]);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Something went wrong." });
    } finally {
      setSaving(false);
      setPending(null);
    }
  };

  const gain = preview?.gain_loss ?? 0;

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Fixed Assets", href: `/${slug}/${FA_BASE}` }, { label: "Asset Disposal" }]} />

      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">Asset Disposal</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Sell, scrap or write off assets and post the gain or loss.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => historyRef.current?.scrollIntoView({ behavior: "smooth" })} className={btnSecondary}>
            <Icon icon="tabler:history" className="text-emerald-600" />
            Disposal History
          </button>
          <button type="button" onClick={reset} className={btnPrimary}>
            <Icon icon="tabler:plus" />
            New Asset Disposal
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

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* FORM */}
        <div className="min-w-0 xl:col-span-7">
          <SectionCard
            icon="tabler:trash-x"
            title={editing ? `Disposal ${form.disposal_no} (Draft)` : "Disposal Details"}
            right={
              editing ? (
                <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">Editing draft</span>
              ) : undefined
            }
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Disposal Date" required error={errors.disposal_date}>
                <DatePicker
                  value={form.disposal_date ? parseISO(form.disposal_date) : undefined}
                  containerClassName="text-sm"
                  onChange={(d) => set("disposal_date", d ? format(d, "yyyy-MM-dd") : "")}
                />
              </Field>
              <Field label="Disposal No.">
                <input
                  disabled
                  value={form.disposal_no}
                  placeholder={nextNo ? `Auto: ${nextNo}` : "Auto-generated on save"}
                  className={`${inputClass} placeholder:font-semibold placeholder:text-emerald-700`}
                />
              </Field>

              <Field label="Asset" required error={errors.asset_id} className="sm:col-span-2">
                <div className="flex gap-1.5">
                  <input
                    readOnly
                    value={form.asset_label}
                    placeholder="Select the asset to dispose"
                    onClick={() => !editing && setLookup("asset")}
                    className={`${inputClass} ${editing ? "" : "cursor-pointer"}`}
                  />
                  {!editing && (
                    <button
                      type="button"
                      title="Find asset"
                      onClick={() => setLookup("asset")}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-emerald-700 hover:bg-emerald-50"
                    >
                      <Icon icon="tabler:search" />
                    </button>
                  )}
                </div>
              </Field>

              <Field label="Disposal Type" required>
                <FaSelect
                  value={form.disposal_type}
                  onChange={(v) => {
                    const t = v as FaDisposalType;
                    setForm((f) => ({
                      ...f,
                      disposal_type: t,
                      ...(WITH_VALUE.includes(t) ? {} : { party_id: "", party_label: "" }),
                      ...(t === "WRITE_OFF" || t === "DONATION" ? { disposal_value: "0", proceeds_account_id: "", proceeds_account_label: "" } : {}),
                    }));
                  }}
                  options={(Object.keys(FA_DISPOSAL_TYPE_LABELS) as FaDisposalType[]).map((t) => ({ value: t, label: FA_DISPOSAL_TYPE_LABELS[t] }))}
                />
              </Field>

              <Field label={withValue ? "Disposal To (Customer)" : "Disposal To"}>
                {withValue ? (
                  <div className="flex gap-1.5">
                    <input
                      value={form.party_id ? form.party_label : form.disposal_to_name}
                      onChange={(e) => !form.party_id && set("disposal_to_name", e.target.value)}
                      readOnly={Boolean(form.party_id)}
                      placeholder="Pick a customer or type a name"
                      className={inputClass}
                    />
                    {form.party_id && (
                      <button
                        type="button"
                        title="Clear"
                        onClick={() => setForm((f) => ({ ...f, party_id: "", party_label: "" }))}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-slate-500 hover:bg-slate-50"
                      >
                        <Icon icon="tabler:x" />
                      </button>
                    )}
                    <button
                      type="button"
                      title="Find customer"
                      onClick={() => setLookup("customer")}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-emerald-700 hover:bg-emerald-50"
                    >
                      <Icon icon="tabler:search" />
                    </button>
                  </div>
                ) : (
                  <input
                    value={form.disposal_to_name}
                    onChange={(e) => set("disposal_to_name", e.target.value)}
                    placeholder={form.disposal_type === "DONATION" ? "Recipient" : "e.g. Scrap dealer (optional)"}
                    className={inputClass}
                  />
                )}
              </Field>

              <Field label="Disposal Value" error={errors.disposal_value}>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.disposal_value}
                  disabled={form.disposal_type === "WRITE_OFF" || form.disposal_type === "DONATION"}
                  onChange={(e) => set("disposal_value", e.target.value)}
                  className={`${inputClass} text-right tabular-nums`}
                />
              </Field>

              <Field label="Gain / (Loss)">
                <div
                  className={`flex h-8 items-center justify-end rounded-md border px-3 text-sm font-bold tabular-nums ${
                    !preview
                      ? "border-slate-200 bg-slate-50 text-slate-400"
                      : gain >= 0
                        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {preview ? (gain >= 0 ? money.precise(gain) : `(${money.precise(-gain)})`) : "—"}
                </div>
              </Field>

              {value > 0 && (
                <Field label="Proceeds Account" required error={errors.proceeds_account_id} className="sm:col-span-2">
                  <div className="flex gap-1.5">
                    <input
                      readOnly
                      value={form.proceeds_account_label}
                      placeholder="Bank or receivable account debited with the proceeds"
                      onClick={() => setLookup("account")}
                      className={`${inputClass} cursor-pointer`}
                    />
                    <button
                      type="button"
                      title="Find account"
                      onClick={() => setLookup("account")}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-emerald-700 hover:bg-emerald-50"
                    >
                      <Icon icon="tabler:search" />
                    </button>
                  </div>
                </Field>
              )}

              <Field label="Notes" className="sm:col-span-2">
                <textarea
                  value={form.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  rows={2}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 dark:border-slate-700 dark:bg-slate-900"
                />
              </Field>
            </div>

            {disposed && <p className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">This asset has already been disposed.</p>}
            {depreciationGap && !disposed && (
              <p className="mt-3 flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <Icon icon="tabler:alert-triangle" className="mt-0.5 shrink-0" />
                <span>
                  Depreciation is posted up to {asset?.last_depreciation_date ? formatDate(asset.last_depreciation_date) : "nothing yet"}. Run depreciation up to{" "}
                  {formatDate(depreciationGap)} first for an accurate book value and gain / loss.{" "}
                  <Link href={`/${slug}/${FA_BASE}/depreciation`} className="font-semibold underline">
                    Open Depreciation
                  </Link>
                </span>
              </p>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button type="button" onClick={reset} disabled={saving} className={btnSecondary}>
                {editing ? "Close Draft" : "Clear"}
              </button>
              <button type="button" onClick={() => validate() && void submit(false)} disabled={saving || disposed || !(form.id ? access.canEdit : access.canCreate)} className={btnSecondary}>
                <Icon icon="tabler:device-floppy" className="text-emerald-600" />
                Save Draft
              </button>
              <button type="button" onClick={() => validate() && setPending({ kind: "post-new" })}
                disabled={saving || disposed || !access.canPost || !(form.id ? access.canEdit : access.canCreate)}
                title={access.canPost ? undefined : "You don't have permission to post disposals"}
                className={btnPrimary}
              >
                {saving ? <Icon icon="tabler:loader-2" className="animate-spin" /> : <Icon icon="tabler:send" />}
                Post Disposal
              </button>
            </div>
          </SectionCard>
        </div>

        {/* SIDE */}
        <div className="min-w-0 space-y-4 xl:col-span-5">
          <AssetInfoCard asset={asset} money={money} slug={slug} loading={assetLoading} />

          <SectionCard icon="tabler:receipt" title="Disposal Summary">
            {!preview ? (
              <p className="py-6 text-center text-sm text-slate-400">Select an asset to see the gain or loss.</p>
            ) : (
              <div className="space-y-2 text-sm">
                {(
                  [
                    ["Cost", money.precise(preview.cost)],
                    ["Accumulated Depreciation", `(${money.precise(preview.accumulated)})`],
                    ["Net Book Value", money.precise(preview.book_value)],
                    ["Disposal Value", money.precise(preview.disposal_value)],
                  ] as const
                ).map(([label, v]) => (
                  <div key={label} className="flex justify-between gap-3">
                    <span className="text-slate-600 dark:text-slate-400">{label}</span>
                    <span className="font-semibold tabular-nums">{v}</span>
                  </div>
                ))}
                <div
                  className={`flex justify-between gap-3 rounded-lg px-2 py-1.5 font-bold ${
                    gain >= 0 ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40" : "bg-rose-50 text-rose-700 dark:bg-rose-950/40"
                  }`}
                >
                  <span>{gain >= 0 ? "Gain on Disposal" : "Loss on Disposal"}</span>
                  <span className="tabular-nums">{money.precise(Math.abs(gain))}</span>
                </div>
                <div className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800">
                  <p className="mb-1 font-semibold text-slate-600">When posted</p>
                  <ul className="space-y-0.5">
                    {preview.accumulated > 0 && <li>Dr Accumulated Depreciation {money.precise(preview.accumulated)}</li>}
                    {preview.disposal_value > 0 && <li>Dr Proceeds Account {money.precise(preview.disposal_value)}</li>}
                    <li>Cr Asset Cost {money.precise(preview.cost)}</li>
                    {gain !== 0 && <li>{gain > 0 ? `Cr Gain on Disposal ${money.precise(gain)}` : `Dr Loss on Disposal ${money.precise(-gain)}`}</li>}
                  </ul>
                </div>
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      {/* HISTORY */}
      <section ref={historyRef} className="min-w-0 rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100">
            <Icon icon="tabler:history" className="text-2xl text-emerald-600" />
            Disposal History
            <span className="font-semibold text-slate-500">({history.length})</span>
          </h2>
          <div className="relative w-64">
            <Icon icon="tabler:search" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} placeholder="Disposal no., asset..." className={`${inputClass} pl-8`} />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2">Disposal No.</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Asset</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Disposed To</th>
                <th className="px-3 py-2 text-right">Book Value</th>
                <th className="px-3 py-2 text-right">Value</th>
                <th className="px-3 py-2 text-right">Gain / (Loss)</th>
                <th className="px-3 py-2">Journal</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {historyLoading && history.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-slate-400">
                    Loading...
                  </td>
                </tr>
              ) : history.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-10 text-center text-slate-400">
                    No disposals yet.
                  </td>
                </tr>
              ) : (
                history.map((d, i) => {
                  const gl = Number(d.gain_loss) || 0;
                  return (
                    <tr key={d.id} className={`${i % 2 ? "bg-slate-50/60 dark:bg-slate-800/20" : ""} ${d.status === "CANCELLED" ? "text-slate-400" : ""}`}>
                      <td className="px-4 py-2 font-semibold text-emerald-800 dark:text-emerald-400">{d.disposal_no}</td>
                      <td className="px-3 py-2">{formatDate(d.disposal_date)}</td>
                      <td className="px-3 py-2">
                        <Link href={`/${slug}/${FA_BASE}/assets/${d.asset_id}`} className="block hover:underline">
                          <span className="block font-semibold">{d.asset_no}</span>
                          <span className="block max-w-[180px] truncate text-xs text-slate-500">{d.asset_name}</span>
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-xs">{FA_DISPOSAL_TYPE_LABELS[d.disposal_type]}</td>
                      <td className="max-w-[160px] truncate px-3 py-2 text-xs">{d.disposal_to_name ?? "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money.precise(Number(d.book_value_at_disposal) || 0)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money.precise(d.disposal_value)}</td>
                      <td className={`px-3 py-2 text-right font-semibold tabular-nums ${gl >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
                        {gl >= 0 ? money.precise(gl) : `(${money.precise(-gl)})`}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs">{d.journal_entry_no ?? "—"}</td>
                      <td className="px-3 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLES[d.status]}`}>
                          {d.status === "DRAFT" ? "Draft" : d.status === "POSTED" ? "Posted" : "Cancelled"}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        {d.status === "DRAFT" && (
                          <span className="flex justify-end gap-1.5">
                            {access.canEdit && (
                              <button type="button" title="Edit draft" onClick={() => openDraft(d)} className="text-emerald-700 hover:text-emerald-900">
                                <Icon icon="tabler:pencil" />
                              </button>
                            )}
                            {access.canPost && (
                              <button type="button" title="Post" onClick={() => setPending({ kind: "post", disposal: d })} className="text-emerald-700 hover:text-emerald-900">
                                <Icon icon="tabler:send" />
                              </button>
                            )}
                            {access.canDelete && (
                              <button type="button" title="Cancel draft" onClick={() => setPending({ kind: "cancel", disposal: d })} className="text-rose-600 hover:text-rose-800">
                                <Icon icon="tabler:x" />
                              </button>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AssetLookupModal
        open={lookup === "asset"}
        title="Select Asset to Dispose"
        onClose={() => setLookup(null)}
        onSelect={(a) => {
          setForm((f) => ({ ...f, asset_id: a.id, asset_label: `${a.asset_no} - ${a.name}` }));
          setErrors((e) => ({ ...e, asset_id: "" }));
          setLookup(null);
        }}
      />
      {lookup === "customer" && (
        <CustomerLookupModal
          open
          onClose={() => setLookup(null)}
          onSelect={(c: CustomerLookupItem) => {
            setForm((f) => ({ ...f, party_id: c.id, party_label: [c.customer_code, c.name].filter(Boolean).join(" - "), disposal_to_name: "" }));
            setLookup(null);
          }}
        />
      )}
      {lookup === "account" && (
        <GLAccountLookupModal
          open
          onClose={() => setLookup(null)}
          onSelect={(a: GLAccountLookupRecord) => {
            setForm((f) => ({ ...f, proceeds_account_id: a.id, proceeds_account_label: `${a.code} – ${a.name}` }));
            setErrors((e) => ({ ...e, proceeds_account_id: "" }));
            setLookup(null);
          }}
        />
      )}

      <ConfirmModal
        open={Boolean(pending)}
        title={pending?.kind === "cancel" ? "Cancel draft disposal?" : "Post disposal?"}
        message={
          pending?.kind === "cancel" ? (
            <>
              Draft <span className="font-semibold">{pending.disposal?.disposal_no}</span> will be cancelled. The asset stays in the register.
            </>
          ) : (
            <>
              {pending?.kind === "post" ? pending.disposal?.asset_no : asset?.asset_no} will be marked as disposed and the journal posted to the G/L. This can&apos;t be
              undone here.
            </>
          )
        }
        confirmLabel={pending?.kind === "cancel" ? "Cancel Draft" : "Post Disposal"}
        tone={pending?.kind === "cancel" ? "danger" : "primary"}
        busy={saving}
        onConfirm={() => void runPending()}
        onClose={() => setPending(null)}
      />
    </div>
  );
}
