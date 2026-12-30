// app/components/fixed-assets/assets/AssetFormView.tsx
// Add / view / edit a fixed asset: Basic, Acquisition, Depreciation and Additional details,
// asset photo, and (for a saved asset) book value, depreciation schedule, history and attachments.

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@iconify/react";
import { format, parseISO } from "date-fns";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import SelectWithAddModal from "@/app/components/common/SelectWithAddModal";
import SupplierLookupModal, { type SupplierLookupItem } from "@/app/components/shared/modals/SupplierLookupModal";
import AttachmentsTab from "@/app/components/shared/AttachmentsTab";
import { useAttachmentUpload } from "@/app/components/shared/AttachmentPicker";
import { DatePicker } from "@/components/ui/date-picker";
import type { FaAsset, FaDepreciationMethod, FaHistoryEntry, FaScheduleRow, FaSubCategory } from "@/types/fixed-asset";
import type { FaSettings } from "@/types/fixed-asset";
import { FA_METHOD_LABELS } from "@/types/fixed-asset";
import { derivedReducingRate, firstDepreciationDate, monthlyDepreciation, type FaFirstMonthRule } from "@/lib/fixed-assets/depreciation";

import {
  AssetStatusBadge,
  FA_BASE,
  FaSelect,
  Field,
  SectionCard,
  btnPrimary,
  btnSecondary,
  categoryIcon,
  faFetch,
  formatDate,
  inputClass,
  makeFaMoney,
} from "../faUi";
import { useFaLookups } from "../hooks/useFaLookups";
import { useFaAccess } from "../hooks/useFaAccess";

type Props = { slug: string; assetId?: string; initialMode?: "view" | "edit" };

type FormState = {
  asset_no: string;
  name: string;
  category_id: string;
  sub_category_id: string;
  location_id: string;
  department_id: string;
  custodian_employee_id: string;
  is_active: boolean;
  purchase_date: string;
  purchase_cost: string;
  supplier_id: string;
  supplier_label: string;
  invoice_no: string;
  depreciation_method: FaDepreciationMethod;
  useful_life_years: string;
  reducing_rate: string;
  residual_value: string;
  depreciation_start_date: string;
  opening_accumulated_depreciation: string;
  serial_no: string;
  model: string;
  registration_no: string;
  remarks: string;
};

const today = () => format(new Date(), "yyyy-MM-dd");

const emptyForm = (): FormState => ({
  asset_no: "",
  name: "",
  category_id: "",
  sub_category_id: "",
  location_id: "",
  department_id: "",
  custodian_employee_id: "",
  is_active: true,
  purchase_date: today(),
  purchase_cost: "",
  supplier_id: "",
  supplier_label: "",
  invoice_no: "",
  depreciation_method: "STRAIGHT_LINE",
  useful_life_years: "",
  reducing_rate: "",
  residual_value: "0",
  depreciation_start_date: today(),
  opening_accumulated_depreciation: "0",
  serial_no: "",
  model: "",
  registration_no: "",
  remarks: "",
});

function fromAsset(a: FaAsset): FormState {
  return {
    asset_no: a.asset_no,
    name: a.name,
    category_id: a.category_id,
    sub_category_id: a.sub_category_id ?? "",
    location_id: a.location_id ?? "",
    department_id: a.department_id ?? "",
    custodian_employee_id: a.custodian_employee_id ?? "",
    is_active: a.is_active,
    purchase_date: a.purchase_date,
    purchase_cost: String(a.purchase_cost),
    supplier_id: a.supplier_id ?? "",
    supplier_label: a.supplier_id ? [a.supplier_code, a.supplier_name].filter(Boolean).join(" - ") : "",
    invoice_no: a.invoice_no ?? "",
    depreciation_method: a.depreciation_method,
    useful_life_years: String(a.useful_life_years),
    reducing_rate: a.reducing_rate == null ? "" : String(a.reducing_rate),
    residual_value: String(a.residual_value),
    depreciation_start_date: a.depreciation_start_date,
    opening_accumulated_depreciation: String(a.opening_accumulated_depreciation),
    serial_no: a.serial_no ?? "",
    model: a.model ?? "",
    registration_no: a.registration_no ?? "",
    remarks: a.remarks ?? "",
  };
}

export default function AssetFormView({ slug, assetId, initialMode = "view" }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const isEdit = Boolean(assetId);
  const listHref = `/${slug}/${FA_BASE}/assets`;

  const { categories, setCategories, locations, setLocations, departments, setDepartments } = useFaLookups();
  const [subCategories, setSubCategories] = useState<FaSubCategory[]>([]);
  const [employees, setEmployees] = useState<{ id: string; name: string; employee_code: string | null }[]>([]);

  const [asset, setAsset] = useState<FaAsset | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editing, setEditing] = useState(!isEdit || initialMode === "edit" || searchParams.get("edit") === "1");
  const [manualNo, setManualNo] = useState(false);
  const [noMenuOpen, setNoMenuOpen] = useState(false);
  const [nextNoPreview, setNextNoPreview] = useState("");
  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [supplierOpen, setSupplierOpen] = useState(false);
  const [defaultsTouched, setDefaultsTouched] = useState(false);
  /* Setup › Fixed Assets › Settings: the default depreciation start for a purchase date */
  const [firstMonthRule, setFirstMonthRule] = useState<FaFirstMonthRule>("PURCHASE_MONTH");

  const [schedule, setSchedule] = useState<FaScheduleRow[]>([]);
  const [history, setHistory] = useState<FaHistoryEntry[]>([]);
  const [sideTab, setSideTab] = useState<"schedule" | "history" | "attachments">("schedule");

  /* Photo: kept locally until the asset is saved */
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const { upload, isUploading } = useAttachmentUpload();

  const access = useFaAccess();
  /* Opened with ?edit=1 by someone who may not edit: stay in view mode */
  useEffect(() => {
    if (access.ready && isEdit && !access.canEdit) setEditing(false);
  }, [access.ready, access.canEdit, isEdit]);
  const readOnly = !editing;
  const [currency, setCurrency] = useState("GBP");
  const fmt = useMemo(() => makeFaMoney(currency), [currency]);

  /* ---------------- load ---------------- */

  useEffect(() => {
    if (isEdit) return;
    let cancelled = false;
    faFetch<FaSettings>("/api/setup/fixed-assets/settings")
      .then((s) => {
        if (cancelled) return;
        setFirstMonthRule(s.first_depreciation_month);
        // New asset not yet touched: start date follows the company's rule
        setForm((f) => ({ ...f, depreciation_start_date: firstDepreciationDate(f.purchase_date, s.first_depreciation_month) }));
      })
      .catch(() => {
        /* keep the default: depreciation starts in the month of purchase */
      });
    return () => {
      cancelled = true;
    };
  }, [isEdit]);

  const loadAsset = useCallback(async () => {
    if (!assetId) return;
    setLoading(true);
    try {
      const [a, s, h] = await Promise.all([
        faFetch<{ data: FaAsset }>(`/api/fixed-assets/assets/${assetId}`),
        faFetch<{ data: FaScheduleRow[] }>(`/api/fixed-assets/assets/${assetId}/schedule`).catch(() => ({ data: [] })),
        faFetch<{ data: FaHistoryEntry[] }>(`/api/fixed-assets/assets/${assetId}/history`).catch(() => ({ data: [] })),
      ]);
      setAsset(a.data);
      setForm(fromAsset(a.data));
      setSchedule(s.data);
      setHistory(h.data);
      setDefaultsTouched(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load the asset.");
    } finally {
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => {
    void loadAsset();
  }, [loadAsset]);

  const loadNextNo = useCallback(() => {
    if (isEdit) return;
    faFetch<{ data: { preview: string } }>("/api/fixed-assets/assets/next-number")
      .then((r) => setNextNoPreview(r.data.preview))
      .catch(() => setNextNoPreview(""));
  }, [isEdit]);

  useEffect(() => {
    loadNextNo();
  }, [loadNextNo]);

  useEffect(() => {
    faFetch<{ data: { currencyCode: string } }>("/api/fixed-assets/assets")
      .then((r) => setCurrency(r.data.currencyCode || "GBP"))
      .catch(() => undefined);
    faFetch<{ data: { id: string; name: string; employee_code: string | null }[] }>("/api/fixed-assets/lookups/employees")
      .then((r) => setEmployees(r.data))
      .catch(() => setEmployees([]));
  }, []);

  useEffect(() => {
    if (!form.category_id) {
      setSubCategories([]);
      return;
    }
    let alive = true;
    fetch(`/api/setup/fixed-assets/sub-categories?categoryId=${form.category_id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: unknown) => alive && setSubCategories(Array.isArray(rows) ? (rows as FaSubCategory[]) : []))
      .catch(() => alive && setSubCategories([]));
    return () => {
      alive = false;
    };
  }, [form.category_id]);

  useEffect(() => () => (photoPreview ? URL.revokeObjectURL(photoPreview) : undefined), [photoPreview]);

  /* ---------------- form helpers ---------------- */

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setFieldErrors((e) => {
      if (!e[key]) return e;
      const next = { ...e };
      delete next[key];
      return next;
    });
  };

  /** Category defaults fill the depreciation fields until the user changes them. */
  const chooseCategory = (id: string) => {
    setForm((f) => {
      const next = { ...f, category_id: id, sub_category_id: "" };
      const cat = categories.find((c) => c.id === id);
      if (cat && !defaultsTouched) {
        next.depreciation_method = cat.default_method;
        next.useful_life_years = String(cat.default_useful_life_years ?? "");
        next.reducing_rate = cat.default_reducing_rate == null ? "" : String(cat.default_reducing_rate);
        const cost = Number(f.purchase_cost) || 0;
        if (cost > 0 && Number(cat.default_residual_percent) > 0) {
          next.residual_value = ((cost * Number(cat.default_residual_percent)) / 100).toFixed(2);
        }
      }
      return next;
    });
  };

  const touchDefaults = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setDefaultsTouched(true);
    set(key, value);
  };

  const hasPostedDepreciation = Boolean(asset && asset.last_depreciation_date);
  /* Rate used when Annual Rate is left empty, shown greyed in the field */
  const derivedRate =
    asset && !form.reducing_rate && asset.reducing_rate == null && asset.reducing_rate_used != null && readOnly
      ? asset.reducing_rate_used
      : derivedReducingRate(Number(form.purchase_cost) || 0, Number(form.residual_value) || 0, Number(form.useful_life_years) || 0);
  const lockDepreciation = readOnly || hasPostedDepreciation || asset?.status === "DISPOSED";

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (!form.name.trim()) e.name = "Asset Name is required.";
    if (manualNo && !form.asset_no.trim()) e.asset_no = "Enter the Asset No. or switch back to automatic numbering.";
    if (!form.category_id) e.category_id = "Category is required.";
    if (!form.location_id) e.location_id = "Location is required.";
    if (!form.purchase_date) e.purchase_date = "Purchase Date is required.";
    if (!(Number(form.purchase_cost) > 0)) e.purchase_cost = "Purchase Cost must be more than 0.";
    if (form.depreciation_method !== "NONE" && !(Number(form.useful_life_years) > 0)) e.useful_life_years = "Useful Life is required.";
    if (!form.depreciation_start_date) e.depreciation_start_date = "Depreciation Start Date is required.";
    if (Number(form.residual_value) >= Number(form.purchase_cost) && Number(form.purchase_cost) > 0)
      e.residual_value = "Residual Value must be less than the Purchase Cost.";
    setFieldErrors(e);
    return Object.keys(e).length === 0;
  };

  const payload = () => ({
    asset_no: isEdit ? form.asset_no : manualNo ? form.asset_no.trim() : "",
    name: form.name.trim(),
    category_id: form.category_id,
    sub_category_id: form.sub_category_id || null,
    location_id: form.location_id,
    department_id: form.department_id || null,
    custodian_employee_id: form.custodian_employee_id || null,
    is_active: form.is_active,
    purchase_date: form.purchase_date,
    purchase_cost: Number(form.purchase_cost) || 0,
    supplier_id: form.supplier_id || null,
    invoice_no: form.invoice_no,
    depreciation_method: form.depreciation_method,
    useful_life_years: form.depreciation_method === "NONE" ? Number(form.useful_life_years) || 1 : Number(form.useful_life_years),
    reducing_rate: form.depreciation_method === "REDUCING_BALANCE" && form.reducing_rate ? Number(form.reducing_rate) : null,
    residual_value: Number(form.residual_value) || 0,
    depreciation_start_date: form.depreciation_start_date,
    opening_accumulated_depreciation: Number(form.opening_accumulated_depreciation) || 0,
    serial_no: form.serial_no,
    model: form.model,
    registration_no: form.registration_no,
    remarks: form.remarks,
  });

  const save = async (andNew = false) => {
    setError("");
    setNotice("");
    if (!validate()) {
      setError("Please complete the required fields.");
      return;
    }
    setSaving(true);
    try {
      const res = await faFetch<{ data: FaAsset }>(isEdit ? `/api/fixed-assets/assets/${assetId}` : "/api/fixed-assets/assets", {
        method: isEdit ? "PUT" : "POST",
        body: JSON.stringify(payload()),
      });
      const saved = res.data;

      if (photo) {
        try {
          await upload("fixed_asset", saved.id, [photo], "Images");
        } catch {
          setNotice("The asset was saved, but the photo could not be uploaded. Try again from the asset.");
        }
      }

      if (andNew) {
        setForm(emptyForm());
        setPhoto(null);
        setPhotoPreview(null);
        setDefaultsTouched(false);
        setManualNo(false);
        loadNextNo();
        setNotice(`${saved.asset_no} saved. Add the next asset.`);
        if (isEdit) router.push(`${listHref}/new`);
        return;
      }
      if (isEdit) {
        setEditing(false);
        setPhoto(null);
        setPhotoPreview(null);
        await loadAsset();
        setNotice("Asset saved.");
      } else {
        router.push(`${listHref}/${saved.id}`);
      }
    } catch (e) {
      const err = e as Error & { field?: string };
      setError(err.message || "Could not save the asset.");
      if (err.field) setFieldErrors((f) => ({ ...f, [err.field as string]: err.message }));
    } finally {
      setSaving(false);
    }
  };

  const cancelEdit = () => {
    if (!isEdit) {
      router.push(listHref);
      return;
    }
    if (asset) setForm(fromAsset(asset));
    setPhoto(null);
    setPhotoPreview(null);
    setFieldErrors({});
    setError("");
    setEditing(false);
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file (JPG, PNG or WebP).");
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setError("The photo must be smaller than 4 MB.");
      return;
    }
    setPhoto(file);
    setPhotoPreview(URL.createObjectURL(file));
    /* A saved asset in view mode: upload straight away */
    if (isEdit && readOnly && assetId) {
      try {
        await upload("fixed_asset", assetId, [file], "Images");
        setPhoto(null);
        await loadAsset();
      } catch {
        setError("The photo could not be uploaded.");
      }
    }
  };

  const categoryName = categories.find((c) => c.id === form.category_id)?.name ?? asset?.category_name ?? null;
  const shownPhoto = photoPreview ?? asset?.image_url ?? null;
  const title = isEdit ? form.name || asset?.name || "Fixed Asset" : "Add Fixed Asset";
  const selectClass = `${inputClass} pr-8`;

  /* ---------------- render ---------------- */

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        <Icon icon="tabler:loader-2" className="mr-2 animate-spin text-xl text-emerald-600" />
        Loading asset...
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-6">
      <Breadcrumbs
        items={[
          { label: "Fixed Assets", href: `/${slug}/${FA_BASE}` },
          { label: "Asset Register", href: listHref },
          { label: isEdit ? asset?.asset_no || "Asset" : "New Asset" },
        ]}
      />

      {/* HEADER */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-4 px-5 py-3 lg:flex-row lg:items-center">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/40">
              <Icon icon={categoryIcon(categoryName, asset?.category_icon)} className="text-3xl text-emerald-700" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold text-slate-950 dark:text-white">{title}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
                {asset?.asset_no && <span>{asset.asset_no}</span>}
                {categoryName && <span>· {categoryName}</span>}
                {!isEdit && <span>Register a new asset in the fixed asset register</span>}
              </div>
            </div>
            {asset && (
              <span className="ml-2 shrink-0">
                <AssetStatusBadge status={asset.status} />
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {readOnly ? (
              <>
                {asset && asset.status !== "DISPOSED" && access.canCreate && (
                  <>
                    <button type="button" onClick={() => router.push(`/${slug}/${FA_BASE}/transfers?assetId=${asset.id}`)} className={btnSecondary}>
                      <Icon icon="tabler:arrows-exchange" className="text-emerald-600" />
                      Transfer
                    </button>
                    <button type="button" onClick={() => router.push(`/${slug}/${FA_BASE}/disposals?assetId=${asset.id}`)} className={btnSecondary}>
                      <Icon icon="tabler:trash-x" className="text-rose-600" />
                      Dispose
                    </button>
                  </>
                )}
                {asset?.status !== "DISPOSED" && access.canEdit && (
                  <button type="button" onClick={() => setEditing(true)} className={btnSecondary}>
                    <Icon icon="tabler:pencil" className="text-emerald-600" />
                    Edit
                  </button>
                )}
                <button type="button" onClick={() => router.push(listHref)} className={btnSecondary}>
                  Close
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={cancelEdit} disabled={saving} className={btnSecondary}>
                  Cancel
                </button>
                {access.canCreate && (
                  <button type="button" onClick={() => void save(true)} disabled={saving || isUploading} className={btnSecondary}>
                    <Icon icon="tabler:copy-plus" className="text-emerald-600" />
                    Save &amp; New
                  </button>
                )}
                <button type="button" onClick={() => void save(false)} disabled={saving || isUploading} className={btnPrimary}>
                  {saving ? <Icon icon="tabler:loader-2" className="animate-spin" /> : <Icon icon="tabler:device-floppy" />}
                  Save
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
          <button type="button" onClick={() => setNotice("")} title="Dismiss">
            <Icon icon="tabler:x" />
          </button>
        </div>
      )}
      {asset?.status === "DISPOSED" && (
        <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <Icon icon="tabler:info-circle" className="shrink-0 text-lg" />
          This asset was disposed on {formatDate(asset.disposed_on)} and is read-only.
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* LEFT: the form */}
        <fieldset disabled={readOnly} className="min-w-0 space-y-4 xl:col-span-8">
          {/* BASIC */}
          <SectionCard icon="tabler:info-square-rounded" title="Basic Information">
            <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_180px]">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Asset Name" required error={fieldErrors.name} className="sm:col-span-2">
                  <input value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="e.g. Toyota Hilux 2.4" className={inputClass} />
                </Field>

                <Field label="Asset No." required={manualNo || isEdit} error={fieldErrors.asset_no}>
                  <div className="relative flex gap-1.5">
                    <input
                      value={isEdit || manualNo ? form.asset_no : ""}
                      onChange={(e) => set("asset_no", e.target.value)}
                      placeholder={isEdit || manualNo ? "Asset No." : nextNoPreview ? `Auto: ${nextNoPreview}` : "Auto-generated on save"}
                      disabled={readOnly || !manualNo}
                      className={`${inputClass} ${!isEdit && !manualNo ? "placeholder:font-semibold placeholder:text-emerald-700" : ""}`}
                    />
                    {!readOnly && !isEdit && (
                      <button
                        type="button"
                        onClick={() => setNoMenuOpen((o) => !o)}
                        title="Asset No. settings"
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md border ${
                          manualNo || noMenuOpen ? "border-emerald-600 bg-emerald-50 text-emerald-700" : "border-slate-300 text-slate-500 hover:bg-slate-50"
                        }`}
                      >
                        <Icon icon="tabler:settings" />
                      </button>
                    )}
                    {noMenuOpen && !readOnly && (
                      <>
                        <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setNoMenuOpen(false)} />
                        <div className="absolute right-0 top-9 z-20 w-64 rounded-lg border border-slate-200 bg-white p-1.5 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900">
                          {(
                            [
                              [false, "Automatic", nextNoPreview ? `Next number: ${nextNoPreview}` : "From the Fixed Asset series"],
                              [true, "Enter manually", "Type your own Asset No."],
                            ] as const
                          ).map(([manual, label, hint]) => (
                            <button
                              key={label}
                              type="button"
                              onClick={() => {
                                setManualNo(manual);
                                if (!manual) set("asset_no", "");
                                setNoMenuOpen(false);
                              }}
                              className={`flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-emerald-50 dark:hover:bg-slate-800 ${
                                manualNo === manual ? "text-emerald-800 dark:text-emerald-300" : "text-slate-700 dark:text-slate-200"
                              }`}
                            >
                              <Icon icon={manualNo === manual ? "tabler:circle-check-filled" : "tabler:circle"} className="mt-0.5 shrink-0 text-emerald-600" />
                              <span>
                                <span className="block font-semibold">{label}</span>
                                <span className="block text-[11px] text-slate-500">{hint}</span>
                              </span>
                            </button>
                          ))}
                          <a
                            href={`/${slug}/setup/system/company?tab=modules-code`}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 flex items-center gap-2 border-t border-slate-100 px-2 pb-1 pt-2 text-xs font-semibold text-emerald-700 hover:underline dark:border-slate-800"
                          >
                            <Icon icon="tabler:external-link" />
                            Change prefix &amp; numbering (Module Codes)
                          </a>
                        </div>
                      </>
                    )}
                  </div>
                </Field>

                <Field label="Category" required error={fieldErrors.category_id}>
                  {/* New categories need G/L accounts, so only company admins add them (Setup › Fixed Assets) */}
                  {access.isAdmin ? (
                    <SelectWithAddModal
                      value={form.category_id}
                      onChange={chooseCategory}
                      items={categories}
                      placeholder="Select category"
                      apiEndpoint="/api/setup/fixed-assets/categories"
                      disabled={readOnly}
                      className={selectClass}
                      onItemAdded={(item) => setCategories((c) => [...c, item as unknown as (typeof categories)[number]])}
                    />
                  ) : (
                    <FaSelect
                      value={form.category_id}
                      onChange={chooseCategory}
                      placeholder="Select category"
                      disabled={readOnly}
                      options={categories.filter((c) => c.is_active || c.id === form.category_id).map((c) => ({ value: c.id, label: c.name }))}
                    />
                  )}
                </Field>

                <Field label="Sub Category">
                  <SelectWithAddModal
                    value={form.sub_category_id}
                    onChange={(v) => set("sub_category_id", v)}
                    items={subCategories}
                    placeholder={form.category_id ? "Select sub category" : "Choose a category first"}
                    apiEndpoint="/api/setup/fixed-assets/sub-categories"
                    payloadExtra={{ category_id: form.category_id }}
                    disabled={readOnly || !form.category_id}
                    className={selectClass}
                    onItemAdded={(item) => setSubCategories((s) => [...s, item as unknown as FaSubCategory])}
                  />
                </Field>

                <Field label="Location" required error={fieldErrors.location_id}>
                  <SelectWithAddModal
                    value={form.location_id}
                    onChange={(v) => set("location_id", v)}
                    items={locations}
                    placeholder="Select location"
                    apiEndpoint="/api/setup/fixed-assets/locations"
                    disabled={readOnly}
                    className={selectClass}
                    onItemAdded={(item) => setLocations((l) => [...l, item as unknown as (typeof locations)[number]])}
                  />
                </Field>

                <Field label="Department">
                  <SelectWithAddModal
                    value={form.department_id}
                    onChange={(v) => set("department_id", v)}
                    items={departments}
                    placeholder="Select department"
                    apiEndpoint="/api/setup/fixed-assets/departments"
                    disabled={readOnly}
                    className={selectClass}
                    onItemAdded={(item) => setDepartments((d) => [...d, item as unknown as (typeof departments)[number]])}
                  />
                </Field>

                <Field label="Custodian" className="sm:col-span-2">
                  <FaSelect
                    value={form.custodian_employee_id}
                    onChange={(v) => set("custodian_employee_id", v)}
                    placeholder="Select employee"
                    disabled={readOnly}
                    options={employees.map((e) => ({ value: e.id, label: e.employee_code ? `${e.employee_code} - ${e.name}` : e.name }))}
                  />
                  {isEdit && !readOnly && (
                    <p className="mt-1 text-[11px] text-slate-500">To move the asset with a record of the move, use Asset Transfer.</p>
                  )}
                </Field>
              </div>

              {/* PHOTO */}
              <div>
                <span className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Asset Image</span>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={isUploading || asset?.status === "DISPOSED" || (readOnly && !access.canEdit)}
                  className="group relative flex aspect-square w-full flex-col items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-slate-500 transition hover:border-emerald-500 hover:bg-emerald-50/50 disabled:cursor-default dark:border-slate-700 dark:bg-slate-800/40"
                  title="Upload a photo"
                >
                  {shownPhoto ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={shownPhoto} alt={form.name || "Asset"} className="h-full w-full object-cover" />
                  ) : (
                    <>
                      <Icon icon="tabler:photo-plus" className="text-4xl text-emerald-600" />
                      <span className="mt-2 text-xs font-semibold">Upload Image</span>
                      <span className="text-[10px] text-slate-400">JPG, PNG · max 4 MB</span>
                    </>
                  )}
                  {isUploading && (
                    <span className="absolute inset-0 flex items-center justify-center bg-white/70">
                      <Icon icon="tabler:loader-2" className="animate-spin text-2xl text-emerald-600" />
                    </span>
                  )}
                  {shownPhoto && (
                    <span className="absolute inset-x-0 bottom-0 bg-slate-900/60 py-1 text-[11px] font-semibold text-white opacity-0 transition group-hover:opacity-100">
                      Change photo
                    </span>
                  )}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void pickPhoto(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
                {photo && !readOnly && <p className="mt-1 text-[11px] text-slate-500">Uploaded when you save.</p>}
              </div>
            </div>
          </SectionCard>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* ACQUISITION */}
            <SectionCard icon="tabler:shopping-cart" title="Acquisition Details">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Purchase Date" required error={fieldErrors.purchase_date}>
                  <DatePicker
                    disabled={readOnly || hasPostedDepreciation}
                    value={form.purchase_date ? parseISO(form.purchase_date) : undefined}
                    containerClassName="text-sm"
                    maxDate={new Date()}
                    onChange={(d) => {
                      const v = d ? format(d, "yyyy-MM-dd") : "";
                      set("purchase_date", v);
                      if (v && !isEdit && !defaultsTouched) set("depreciation_start_date", firstDepreciationDate(v, firstMonthRule));
                    }}
                  />
                </Field>
                <Field label="Purchase Cost" required error={fieldErrors.purchase_cost}>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.purchase_cost}
                    disabled={readOnly || hasPostedDepreciation}
                    onChange={(e) => set("purchase_cost", e.target.value)}
                    placeholder="0.00"
                    className={`${inputClass} text-right tabular-nums`}
                  />
                </Field>
                <Field label="Supplier">
                  <div className="flex gap-1.5">
                    <input readOnly value={form.supplier_label} placeholder="Select supplier" className={`${inputClass} cursor-pointer`} onClick={() => !readOnly && setSupplierOpen(true)} />
                    {!readOnly && form.supplier_id && (
                      <button
                        type="button"
                        title="Clear supplier"
                        onClick={() => setForm((f) => ({ ...f, supplier_id: "", supplier_label: "" }))}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-slate-500 hover:bg-slate-50"
                      >
                        <Icon icon="tabler:x" />
                      </button>
                    )}
                    {!readOnly && (
                      <button
                        type="button"
                        title="Find supplier"
                        onClick={() => setSupplierOpen(true)}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-300 text-emerald-700 hover:bg-emerald-50"
                      >
                        <Icon icon="tabler:search" />
                      </button>
                    )}
                  </div>
                </Field>
                <Field label="Invoice No.">
                  <input value={form.invoice_no} onChange={(e) => set("invoice_no", e.target.value)} placeholder="Supplier invoice no." className={inputClass} />
                </Field>
              </div>
            </SectionCard>

            {/* DEPRECIATION */}
            <SectionCard icon="tabler:chart-line" title="Depreciation Details">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Depreciation Method" required>
                  <FaSelect
                    value={form.depreciation_method}
                    disabled={lockDepreciation}
                    onChange={(v) => touchDefaults("depreciation_method", v as FaDepreciationMethod)}
                    options={(Object.keys(FA_METHOD_LABELS) as FaDepreciationMethod[]).map((m) => ({ value: m, label: FA_METHOD_LABELS[m] }))}
                  />
                </Field>
                <Field label="Useful Life (Years)" required={form.depreciation_method !== "NONE"} error={fieldErrors.useful_life_years}>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={form.useful_life_years}
                    disabled={lockDepreciation || form.depreciation_method === "NONE"}
                    onChange={(e) => touchDefaults("useful_life_years", e.target.value)}
                    placeholder="e.g. 5"
                    className={inputClass}
                  />
                </Field>
                {form.depreciation_method === "REDUCING_BALANCE" && (
                  <Field label="Annual Rate (%)">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={form.reducing_rate}
                      disabled={lockDepreciation}
                      onChange={(e) => touchDefaults("reducing_rate", e.target.value)}
                      placeholder={derivedRate > 0 ? `${derivedRate.toFixed(2)} (from the life)` : "Worked out from the life"}
                      title={form.reducing_rate ? undefined : "Left empty, the rate that takes the cost down to the residual value over the useful life is used."}
                      className={inputClass}
                    />
                  </Field>
                )}
                <Field label="Residual Value" error={fieldErrors.residual_value}>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.residual_value}
                    disabled={lockDepreciation}
                    onChange={(e) => touchDefaults("residual_value", e.target.value)}
                    className={`${inputClass} text-right tabular-nums`}
                  />
                </Field>
                <Field label="Depreciation Start Date" required error={fieldErrors.depreciation_start_date}>
                  <DatePicker
                    disabled={lockDepreciation}
                    value={form.depreciation_start_date ? parseISO(form.depreciation_start_date) : undefined}
                    containerClassName="text-sm"
                    minDate={form.purchase_date ? parseISO(form.purchase_date) : undefined}
                    onChange={(d) => touchDefaults("depreciation_start_date", d ? format(d, "yyyy-MM-dd") : "")}
                  />
                </Field>
                {(!isEdit || Number(form.opening_accumulated_depreciation) > 0) && (
                  <Field label="Opening Accum. Depreciation" error={fieldErrors.opening_accumulated_depreciation}>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.opening_accumulated_depreciation}
                      disabled={lockDepreciation}
                      onChange={(e) => set("opening_accumulated_depreciation", e.target.value)}
                      title="Depreciation already charged before the asset was entered here"
                      className={`${inputClass} text-right tabular-nums`}
                    />
                  </Field>
                )}
              </div>
              {hasPostedDepreciation && editing && (
                <p className="mt-3 rounded-md bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  Depreciation has been posted, so cost and depreciation settings are locked.
                </p>
              )}
            </SectionCard>
          </div>

          {/* ADDITIONAL */}
          <SectionCard icon="tabler:list-details" title="Additional Information">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Serial No. / VIN">
                <input value={form.serial_no} onChange={(e) => set("serial_no", e.target.value)} className={inputClass} />
              </Field>
              <Field label="Model">
                <input value={form.model} onChange={(e) => set("model", e.target.value)} className={inputClass} />
              </Field>
              <Field label="Registration No.">
                <input value={form.registration_no} onChange={(e) => set("registration_no", e.target.value)} className={inputClass} />
              </Field>
              <Field label="Remarks" className="sm:col-span-3">
                <textarea
                  value={form.remarks}
                  onChange={(e) => set("remarks", e.target.value)}
                  rows={3}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100 disabled:border-slate-200 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </Field>
            </div>
            <label className="mt-4 flex w-fit items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => set("is_active", e.target.checked)}
                className="h-4 w-4 accent-emerald-700"
              />
              Active Asset
              <span className="text-xs font-normal text-slate-500">(inactive assets are not depreciated)</span>
            </label>
          </SectionCard>
        </fieldset>

        {/* RIGHT: values, schedule, history */}
        <div className="min-w-0 space-y-4 xl:col-span-4">
          <SectionCard icon="tabler:scale" title="Book Value">
            <BookValue form={form} asset={asset} money={fmt} />
          </SectionCard>

          {isEdit && assetId ? (
            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-5 border-b border-slate-200 px-5 pt-3 dark:border-slate-800">
                {(
                  [
                    ["schedule", "Schedule"],
                    ["history", "History"],
                    ["attachments", "Attachments"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSideTab(key)}
                    className={`relative pb-3 text-sm font-semibold ${sideTab === key ? "text-emerald-700" : "text-slate-600 hover:text-emerald-700"}`}
                  >
                    {label}
                    {sideTab === key && <span className="absolute bottom-0 left-0 h-[3px] w-full rounded-t-full bg-emerald-600" />}
                  </button>
                ))}
              </div>
              <div className="p-4">
                {sideTab === "schedule" && <ScheduleTable rows={schedule} money={fmt} />}
                {sideTab === "history" && <HistoryList rows={history} />}
                {sideTab === "attachments" && <AttachmentsTab module="fixed_asset" recordId={assetId} readonly={asset?.status === "DISPOSED" || !access.canEdit} />}
              </div>
            </section>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900">
              <Icon icon="tabler:calendar-stats" className="mx-auto text-4xl text-emerald-600" />
              <p className="mt-2">The depreciation schedule, history and attachments appear after the asset is saved.</p>
            </div>
          )}
        </div>
      </div>

      {supplierOpen && (
        <SupplierLookupModal
          open={supplierOpen}
          onClose={() => setSupplierOpen(false)}
          onSelect={(s: SupplierLookupItem) => {
            setForm((f) => ({ ...f, supplier_id: s.id, supplier_label: [s.supplier_code, s.name].filter(Boolean).join(" - ") }));
            setSupplierOpen(false);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function BookValue({ form, asset, money }: { form: FormState; asset: FaAsset | null; money: ReturnType<typeof makeFaMoney> }) {
  const cost = asset ? asset.purchase_cost : Number(form.purchase_cost) || 0;
  const accumulated = asset ? asset.accumulated_depreciation : Number(form.opening_accumulated_depreciation) || 0;
  const residual = asset ? asset.residual_value : Number(form.residual_value) || 0;
  const nbv = cost - accumulated;
  const depreciable = Math.max(0, cost - residual);
  const pct = depreciable > 0 ? Math.min(100, (accumulated / depreciable) * 100) : 0;

  let monthly = asset?.monthly_depreciation ?? 0;
  if (!asset) {
    const life = Number(form.useful_life_years) || 0;
    if (form.depreciation_method === "STRAIGHT_LINE" && life > 0) monthly = depreciable / (life * 12);
    else if (form.depreciation_method === "REDUCING_BALANCE" && life > 0 && cost > 0) {
      monthly = monthlyDepreciation({
        method: "REDUCING_BALANCE",
        cost,
        residual,
        usefulLifeYears: life,
        reducingRate: form.reducing_rate ? Number(form.reducing_rate) : null,
        accumulated,
        periodIndex: 0,
      });
    }
  }

  const rows: [string, string, boolean?][] = [
    ["Cost", money.precise(cost)],
    ["Accumulated Depreciation", money.precise(accumulated)],
    ["Net Book Value", money.precise(nbv), true],
    ["Residual Value", money.precise(residual)],
    ["Monthly Depreciation", money.precise(monthly)],
  ];
  if (asset) rows.push(["Last Run", formatDate(asset.last_depreciation_date)], ["Next Run", formatDate(asset.next_depreciation_date)]);

  return (
    <div>
      <dl className="space-y-2 text-sm">
        {rows.map(([label, value, strong]) => (
          <div key={label} className={`flex items-center justify-between gap-3 ${strong ? "rounded-lg bg-emerald-50 px-2 py-1.5 dark:bg-emerald-950/40" : ""}`}>
            <dt className={strong ? "font-semibold text-emerald-800 dark:text-emerald-300" : "text-slate-600 dark:text-slate-400"}>{label}</dt>
            <dd className={`tabular-nums ${strong ? "font-bold text-emerald-900 dark:text-emerald-200" : "font-semibold text-slate-900 dark:text-slate-100"}`}>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4">
        <div className="mb-1 flex justify-between text-[11px] font-medium text-slate-500">
          <span>Depreciated</span>
          <span>{pct.toFixed(0)}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}

function ScheduleTable({ rows, money }: { rows: FaScheduleRow[]; money: ReturnType<typeof makeFaMoney> }) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-slate-500">No depreciation scheduled for this asset.</p>;
  const label = (p: string) => {
    const d = parseISO(`${p}-01`);
    return Number.isNaN(d.getTime()) ? p : format(d, "MMM yyyy");
  };
  return (
    <div className="max-h-[420px] overflow-y-auto">
      <table className="w-full text-xs">
        <thead className="sticky top-0 bg-slate-50 text-left font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          <tr>
            <th className="px-2 py-1.5">Period</th>
            <th className="px-2 py-1.5 text-right">Amount</th>
            <th className="px-2 py-1.5 text-right">Accum.</th>
            <th className="px-2 py-1.5 text-right">NBV</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {rows.map((r) => (
            <tr key={r.period} className={r.posted ? "" : "text-slate-500"}>
              <td className="px-2 py-1.5">
                <span className="flex items-center gap-1.5">
                  <span className={`h-1.5 w-1.5 rounded-full ${r.posted ? "bg-emerald-600" : "bg-slate-300"}`} title={r.posted ? "Posted" : "Projected"} />
                  {label(r.period)}
                </span>
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">{money.precise(r.amount)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{money.precise(r.accumulated)}</td>
              <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{money.precise(r.closing_nbv)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 flex items-center gap-3 text-[11px] text-slate-500">
        <span className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" /> Posted
        </span>
        <span className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-slate-300" /> Projected
        </span>
      </p>
    </div>
  );
}

const HISTORY_ICONS: Record<string, string> = {
  CREATED: "tabler:circle-plus",
  UPDATED: "tabler:pencil",
  TRANSFERRED: "tabler:arrows-exchange",
  DEPRECIATED: "tabler:trending-down",
  DEPRECIATION_REVERSED: "tabler:arrow-back-up",
  DISPOSED: "tabler:trash-x",
  DISPOSAL_CANCELLED: "tabler:arrow-back-up",
};

function HistoryList({ rows }: { rows: FaHistoryEntry[] }) {
  if (!rows.length) return <p className="py-8 text-center text-sm text-slate-500">No history yet.</p>;
  return (
    <ol className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
      {rows.map((h) => (
        <li key={h.id} className="flex gap-3">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40">
            <Icon icon={HISTORY_ICONS[h.event_type] ?? "tabler:point"} />
          </span>
          <div className="min-w-0">
            <p className="text-sm text-slate-800 dark:text-slate-200">{h.description}</p>
            <p className="text-[11px] text-slate-500">
              {formatDate(h.event_date)}
              {h.created_by_name ? ` · ${h.created_by_name}` : ""}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}
