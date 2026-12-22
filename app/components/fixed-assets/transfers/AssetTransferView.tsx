// app/components/fixed-assets/transfers/AssetTransferView.tsx
// Asset Transfer: move an asset to another location, department or custodian,
// with asset information, a From → To summary and the transfer history.

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { DatePicker } from "@/components/ui/date-picker";
import type { FaTransfer } from "@/types/fixed-asset";

import { ConfirmModal, FA_BASE, FaSelect, Field, SectionCard, btnPrimary, btnSecondary, faFetch, formatDate, inputClass, makeFaMoney } from "../faUi";
import { useFaLookups } from "../hooks/useFaLookups";
import { useFaAsset, useFaCurrency, useNextNumber } from "../hooks/useFaAsset";
import AssetInfoCard from "../shared/AssetInfoCard";
import AssetLookupModal from "../shared/AssetLookupModal";
import { useFaAccess } from "../hooks/useFaAccess";

type Employee = { id: string; name: string; employee_code: string | null };

type FormState = {
  transfer_date: string;
  asset_id: string;
  asset_label: string;
  to_location_id: string;
  to_department_id: string;
  to_custodian_id: string;
  reason: string;
  notes: string;
};

const blank = (): FormState => ({
  transfer_date: format(new Date(), "yyyy-MM-dd"),
  asset_id: "",
  asset_label: "",
  to_location_id: "",
  to_department_id: "",
  to_custodian_id: "",
  reason: "",
  notes: "",
});

export default function AssetTransferView({ slug }: { slug: string }) {
  const searchParams = useSearchParams();
  const access = useFaAccess();
  const { locations, departments } = useFaLookups();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [form, setForm] = useState<FormState>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [lookupOpen, setLookupOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [history, setHistory] = useState<FaTransfer[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historySearch, setHistorySearch] = useState("");
  const [onlyThisAsset, setOnlyThisAsset] = useState(false);
  const [cancelling, setCancelling] = useState<FaTransfer | null>(null);
  const historyRef = useRef<HTMLElement>(null);

  const { asset, loading: assetLoading, reload: reloadAsset } = useFaAsset(form.asset_id);
  const currency = useFaCurrency();
  const money = useMemo(() => makeFaMoney(currency), [currency]);
  const { preview: nextNo, reload: reloadNextNo } = useNextNumber("transfer");

  /* Preselect ?assetId= (from the asset form) */
  useEffect(() => {
    const id = searchParams.get("assetId");
    if (id) setForm((f) => ({ ...f, asset_id: id }));
  }, [searchParams]);

  useEffect(() => {
    if (asset && !form.asset_label) setForm((f) => ({ ...f, asset_label: `${asset.asset_no} - ${asset.name}` }));
  }, [asset, form.asset_label]);

  useEffect(() => {
    faFetch<{ data: Employee[] }>("/api/fixed-assets/lookups/employees")
      .then((r) => setEmployees(r.data))
      .catch(() => setEmployees([]));
  }, []);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const q = new URLSearchParams({ limit: "200" });
      if (historySearch.trim()) q.set("search", historySearch.trim());
      if (onlyThisAsset && form.asset_id) q.set("assetId", form.asset_id);
      const res = await faFetch<{ data: FaTransfer[] }>(`/api/fixed-assets/transfers?${q}`);
      setHistory(res.data);
    } catch {
      setHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [historySearch, onlyThisAsset, form.asset_id]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadHistory(), 250);
    return () => window.clearTimeout(t);
  }, [loadHistory]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: "", to: "" }));
  };

  const employeeName = (id: string) => {
    const e = employees.find((x) => x.id === id);
    return e ? (e.employee_code ? `${e.employee_code} - ${e.name}` : e.name) : null;
  };

  /* Effective destination: unchanged fields keep the current value */
  const to = {
    location: form.to_location_id ? (locations.find((l) => l.id === form.to_location_id)?.name ?? null) : (asset?.location_name ?? null),
    department: form.to_department_id ? (departments.find((d) => d.id === form.to_department_id)?.name ?? null) : (asset?.department_name ?? null),
    custodian: form.to_custodian_id ? employeeName(form.to_custodian_id) : (asset?.custodian_name ?? null),
  };
  const changes = asset
    ? [
        { label: "Location", icon: "tabler:map-pin", from: asset.location_name, to: to.location, changed: Boolean(form.to_location_id && form.to_location_id !== asset.location_id) },
        { label: "Department", icon: "tabler:building", from: asset.department_name, to: to.department, changed: Boolean(form.to_department_id && form.to_department_id !== asset.department_id) },
        { label: "Custodian", icon: "tabler:user", from: asset.custodian_name, to: to.custodian, changed: Boolean(form.to_custodian_id && form.to_custodian_id !== asset.custodian_employee_id) },
      ]
    : [];
  const anyChange = changes.some((c) => c.changed);
  const disposed = asset?.status === "DISPOSED";

  const reset = () => {
    setForm(blank());
    setErrors({});
    setMessage(null);
  };

  const save = async () => {
    const e: Record<string, string> = {};
    if (!form.transfer_date) e.transfer_date = "Transfer Date is required.";
    if (!form.asset_id) e.asset_id = "Select the asset to transfer.";
    if (!form.reason.trim()) e.reason = "Reason for Transfer is required.";
    if (form.asset_id && !anyChange) e.to = "Choose a new location, department or custodian.";
    setErrors(e);
    if (Object.values(e).some(Boolean)) return;

    setSaving(true);
    setMessage(null);
    try {
      const res = await faFetch<{ data: FaTransfer }>("/api/fixed-assets/transfers", {
        method: "POST",
        body: JSON.stringify({
          transfer_date: form.transfer_date,
          asset_id: form.asset_id,
          to_location_id: changes[0]?.changed ? form.to_location_id : null,
          to_department_id: changes[1]?.changed ? form.to_department_id : null,
          to_custodian_id: changes[2]?.changed ? form.to_custodian_id : null,
          reason: form.reason,
          notes: form.notes,
        }),
      });
      setMessage({ tone: "ok", text: `Transfer ${res.data.transfer_no} saved: ${res.data.asset_no} has been moved.` });
      setForm((f) => ({ ...blank(), asset_id: f.asset_id, asset_label: f.asset_label }));
      await Promise.all([reloadAsset(), loadHistory()]);
      reloadNextNo();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not save the transfer." });
    } finally {
      setSaving(false);
    }
  };

  const cancelTransfer = async () => {
    if (!cancelling) return;
    setSaving(true);
    try {
      await faFetch(`/api/fixed-assets/transfers/${cancelling.id}`, { method: "DELETE" });
      setMessage({ tone: "ok", text: `Transfer ${cancelling.transfer_no} cancelled; ${cancelling.asset_no} moved back.` });
      setCancelling(null);
      await Promise.all([loadHistory(), form.asset_id ? reloadAsset() : Promise.resolve()]);
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : "Could not cancel the transfer." });
      setCancelling(null);
    } finally {
      setSaving(false);
    }
  };

  /* The latest completed transfer of each asset can be cancelled */
  const latestByAsset = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of history) if (t.status === "COMPLETED" && !map.has(t.asset_id)) map.set(t.asset_id, t.id);
    return map;
  }, [history]);

  const fromBox = "flex h-8 items-center rounded-md border border-slate-200 bg-slate-50 px-3 text-sm text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300";

  return (
    <div className="space-y-4">
      <Breadcrumbs items={[{ label: "Fixed Assets", href: `/${slug}/${FA_BASE}` }, { label: "Asset Transfer" }]} />

      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">Asset Transfer</h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Move assets between locations, departments and custodians.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => historyRef.current?.scrollIntoView({ behavior: "smooth" })} className={btnSecondary}>
            <Icon icon="tabler:history" className="text-emerald-600" />
            Transfer History
          </button>
          <button type="button" onClick={reset} className={btnPrimary}>
            <Icon icon="tabler:plus" />
            New Asset Transfer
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
          <SectionCard icon="tabler:arrows-exchange" title="Transfer Details">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Transfer Date" required error={errors.transfer_date}>
                <DatePicker
                  value={form.transfer_date ? parseISO(form.transfer_date) : undefined}
                  containerClassName="text-sm"
                  onChange={(d) => set("transfer_date", d ? format(d, "yyyy-MM-dd") : "")}
                />
              </Field>
              <Field label="Transfer No.">
                <input disabled value="" placeholder={nextNo ? `Auto: ${nextNo}` : "Auto-generated on save"} className={`${inputClass} placeholder:font-semibold placeholder:text-emerald-700`} />
              </Field>

              <Field label="Asset" required error={errors.asset_id} className="sm:col-span-2">
                <div className="flex gap-1.5">
                  <input readOnly value={form.asset_label} placeholder="Select the asset to transfer" onClick={() => setLookupOpen(true)} className={`${inputClass} cursor-pointer`} />
                  <button
                    type="button"
                    title="Find asset"
                    onClick={() => setLookupOpen(true)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-emerald-700 hover:bg-emerald-50"
                  >
                    <Icon icon="tabler:search" />
                  </button>
                </div>
              </Field>
            </div>

            {disposed && (
              <p className="mt-3 rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">This asset has been disposed and can&apos;t be transferred.</p>
            )}

            {/* FROM → TO */}
            <div className="mt-5 grid grid-cols-[1fr_auto_1fr] items-end gap-x-3 gap-y-3">
              <span className="text-xs font-bold uppercase tracking-wide text-slate-500">From (current)</span>
              <span />
              <span className="text-xs font-bold uppercase tracking-wide text-emerald-700">To</span>

              {(
                [
                  ["Location", asset?.location_name, "to_location_id", locations.map((l) => ({ value: l.id, label: l.code ? `${l.code} - ${l.name}` : l.name }))],
                  ["Department", asset?.department_name, "to_department_id", departments.map((d) => ({ value: d.id, label: d.code ? `${d.code} - ${d.name}` : d.name }))],
                  [
                    "Custodian",
                    asset?.custodian_name,
                    "to_custodian_id",
                    employees.map((e) => ({ value: e.id, label: e.employee_code ? `${e.employee_code} - ${e.name}` : e.name })),
                  ],
                ] as const
              ).map(([label, from, key, options]) => (
                <div key={key} className="contents">
                  <div>
                    <span className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">From {label}</span>
                    <div className={fromBox}>{from || "—"}</div>
                  </div>
                  <Icon icon="tabler:arrow-right" className="mb-2 text-lg text-emerald-600" />
                  <div>
                    <span className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">To {label}</span>
                    <FaSelect
                      value={form[key]}
                      onChange={(v) => set(key, v)}
                      placeholder={from ? `Keep ${from}` : "No change"}
                      disabled={!asset || disposed}
                      options={options.map((o) => ({ value: o.value, label: o.label }))}
                    />
                  </div>
                </div>
              ))}
            </div>
            {errors.to && <p className="mt-2 text-[11px] font-medium text-rose-600">{errors.to}</p>}

            <div className="mt-5 grid grid-cols-1 gap-4">
              <Field label="Reason for Transfer" required error={errors.reason}>
                <input value={form.reason} onChange={(e) => set("reason", e.target.value)} placeholder="e.g. Relocated to the new branch" maxLength={250} className={inputClass} />
              </Field>
              <Field label="Notes">
                <textarea
                  value={form.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  rows={2}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 dark:border-slate-700 dark:bg-slate-900"
                />
              </Field>
            </div>

            <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button type="button" onClick={reset} disabled={saving} className={btnSecondary}>
                Clear
              </button>
              <button type="button" onClick={() => void save()} disabled={saving || disposed || !access.canCreate} title={access.canCreate ? undefined : "You don't have permission to transfer assets"} className={btnPrimary}>
                {saving ? <Icon icon="tabler:loader-2" className="animate-spin" /> : <Icon icon="tabler:arrows-exchange" />}
                Transfer Asset
              </button>
            </div>
          </SectionCard>
        </div>

        {/* SIDE */}
        <div className="min-w-0 space-y-4 xl:col-span-5">
          <AssetInfoCard asset={asset} money={money} slug={slug} loading={assetLoading} />

          <SectionCard icon="tabler:route" title="Transfer Summary">
            {!asset ? (
              <p className="py-6 text-center text-sm text-slate-400">Select an asset and where it is going.</p>
            ) : (
              <div className="space-y-3">
                {changes.map((c) => (
                  <div
                    key={c.label}
                    className={`rounded-lg border p-3 ${c.changed ? "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/30" : "border-slate-200 dark:border-slate-800"}`}
                  >
                    <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <Icon icon={c.icon} className="text-emerald-600" />
                      {c.label}
                      {!c.changed && <span className="font-normal text-slate-400">· no change</span>}
                    </p>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-400">{c.from || "—"}</span>
                      <Icon icon="tabler:arrow-right" className={c.changed ? "text-emerald-600" : "text-slate-300"} />
                      <span className={`min-w-0 flex-1 truncate text-right font-semibold ${c.changed ? "text-emerald-800 dark:text-emerald-300" : "text-slate-600"}`}>
                        {c.to || "—"}
                      </span>
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/50">
                  <span className="text-slate-600 dark:text-slate-400">Book value transferred</span>
                  <span className="font-bold tabular-nums">{money.precise(asset.net_book_value)}</span>
                </div>
                <p className="text-[11px] text-slate-500">A transfer moves the asset straight away. It doesn&apos;t post to the G/L.</p>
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
            Transfer History
            <span className="font-semibold text-slate-500">({history.length})</span>
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {form.asset_id && (
              <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                <input type="checkbox" checked={onlyThisAsset} onChange={(e) => setOnlyThisAsset(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-700" />
                Selected asset only
              </label>
            )}
            <div className="relative w-64">
              <Icon icon="tabler:search" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} placeholder="Transfer no., asset..." className={`${inputClass} pl-8`} />
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2">Transfer No.</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Asset</th>
                <th className="px-3 py-2">Location</th>
                <th className="px-3 py-2">Department</th>
                <th className="px-3 py-2">Custodian</th>
                <th className="px-3 py-2">Reason</th>
                <th className="px-3 py-2">By</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2" />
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
                    No transfers yet.
                  </td>
                </tr>
              ) : (
                history.map((t, i) => (
                  <tr key={t.id} className={`${i % 2 ? "bg-slate-50/60 dark:bg-slate-800/20" : ""} ${t.status === "CANCELLED" ? "text-slate-400" : ""}`}>
                    <td className="px-4 py-2 font-semibold text-emerald-800 dark:text-emerald-400">{t.transfer_no}</td>
                    <td className="px-3 py-2">{formatDate(t.transfer_date)}</td>
                    <td className="px-3 py-2">
                      <Link href={`/${slug}/${FA_BASE}/assets/${t.asset_id}`} className="block hover:underline">
                        <span className="block font-semibold">{t.asset_no}</span>
                        <span className="block max-w-[180px] truncate text-xs text-slate-500">{t.asset_name}</span>
                      </Link>
                    </td>
                    <FromTo from={t.from_location_name} to={t.to_location_name} />
                    <FromTo from={t.from_department_name} to={t.to_department_name} />
                    <FromTo from={t.from_custodian_name} to={t.to_custodian_name} />
                    <td className="max-w-[200px] truncate px-3 py-2 text-xs" title={t.reason}>
                      {t.reason}
                    </td>
                    <td className="px-3 py-2 text-xs">{t.created_by_name ?? "—"}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          t.status === "COMPLETED" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {t.status === "COMPLETED" ? "Completed" : "Cancelled"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {latestByAsset.get(t.asset_id) === t.id && access.canDelete && (
                        <button type="button" title="Cancel transfer (move the asset back)" onClick={() => setCancelling(t)} className="text-rose-600 hover:text-rose-800">
                          <Icon icon="tabler:arrow-back-up" className="text-lg" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <AssetLookupModal
        open={lookupOpen}
        title="Select Asset to Transfer"
        onClose={() => setLookupOpen(false)}
        onSelect={(a) => {
          setForm((f) => ({ ...f, asset_id: a.id, asset_label: `${a.asset_no} - ${a.name}`, to_location_id: "", to_department_id: "", to_custodian_id: "" }));
          setErrors((e) => ({ ...e, asset_id: "" }));
          setLookupOpen(false);
        }}
      />

      <ConfirmModal
        open={Boolean(cancelling)}
        title="Cancel transfer?"
        message={
          <>
            Transfer <span className="font-semibold">{cancelling?.transfer_no}</span> will be cancelled and {cancelling?.asset_no} moved back to where it was.
          </>
        }
        confirmLabel="Cancel Transfer"
        busy={saving}
        onConfirm={() => void cancelTransfer()}
        onClose={() => setCancelling(null)}
      />
    </div>
  );
}

function FromTo({ from, to }: { from: string | null; to: string | null }) {
  if ((from ?? "") === (to ?? "")) return <td className="px-3 py-2 text-xs text-slate-400">{from ?? "—"}</td>;
  return (
    <td className="px-3 py-2 text-xs">
      <span className="text-slate-500">{from ?? "—"}</span>
      <Icon icon="tabler:arrow-right" className="mx-1 inline text-emerald-600" />
      <span className="font-semibold">{to ?? "—"}</span>
    </td>
  );
}
