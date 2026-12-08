// app/components/finance/AccountForm.tsx
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";

interface DropdownItem {
  id: string;
  name: string;
  startRangeCode: string;
  endRangeCode: string;
}

interface PreDataResponse {
  categories: DropdownItem[];
  subCategories: DropdownItem[];
  Headings: DropdownItem[];
}

interface LookupAccount {
  id: string;
  code: string;
  name: string;
  gl_account_type:
    | "Category"
    | "Sub-Category"
    | "Heading"
    | "Posting"
    | "End Total";
  parent_id?: string | null;
}

interface VatRateLookup {
  id: string;
  name: string;
  rate: number;
}

type Props = {
  slug: string;
  id?: string; // If present: Update Mode. If absent: Create Mode.
  /** Called after a successful save (modal use). Defaults to going back to the list. */
  onSuccess?: () => void;
  /** Called on Cancel (modal use). Defaults to going back to the list. */
  onCancel?: () => void;
  /** "modal": no outer card, footer sticks to the modal bottom. */
  variant?: "page" | "modal";
};

const labelClass =
  "mb-1 block text-[12px] font-medium text-slate-700 dark:text-slate-300";
const inputClass =
  "h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-500/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900";

const ACCOUNT_TYPES: { value: string; label: string; icon: string; hint: string }[] = [
  { value: "Heading", label: "Heading", icon: "tabler:heading", hint: "Groups accounts" },
  { value: "Posting", label: "Posting", icon: "tabler:file-dollar", hint: "Takes entries" },
  { value: "End Total", label: "End Total", icon: "tabler:sum", hint: "Sums a range" },
];

function Required() {
  return <span className="text-red-500">*</span>;
}

export default function AccountForm({
  slug,
  id,
  onSuccess,
  onCancel,
  variant = "page",
}: Props) {
  const router = useRouter();
  const isEditMode = !!id;
  const isModal = variant === "modal";
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const goBack = () => {
    if (onCancel) onCancel();
    else router.push(`/${slug}/finance/chart-of-accounts`);
  };

  const [preData, setPreData] = useState<PreDataResponse>({
    categories: [],
    subCategories: [],
    Headings: [],
  });

  const [lookupAccounts, setLookupAccounts] = useState<LookupAccount[]>([]);
  const [vatRates, setVatRates] = useState<VatRateLookup[]>([]);
  const [loading, setLoading] = useState(true);

  const [form, setForm] = useState({
    code: "",
    name: "",
    account_type: "ASSET", //  as AccountTypeKeys
    gl_account_type: "Posting",
    category_id: "",
    sub_category_id: "",
    heading_id: "",
    gl_no_display_as: "",
    vat_rate_id: "",
    status: "Active",
    range_start_code: "",
    range_end_code: "",
  });

  /* ---------------- DATA HYDRATION ---------------- */
  useEffect(() => {
    const loadData = async () => {
      try {
        const endpoints = [
          fetch("/api/finance/accounts"),
          fetch("/api/setup/vat-rates"),
          fetch("/api/finance/accounts/predata", { method: "POST" }),
        ];

        if (isEditMode) {
          endpoints.push(fetch(`/api/finance/accounts/${id}`));
        }

        const responses = await Promise.all(endpoints);
        const accData: LookupAccount[] = await responses[0].json();
        const vatData: VatRateLookup[] = await responses[1].json();
        const preDataPayload: PreDataResponse = await responses[2].json();

        setLookupAccounts(accData);
        setVatRates(vatData);
        setPreData(preDataPayload);

        if (isEditMode && responses[3]) {
          const current = await responses[3].json();

          let inferredCategoryId = "";
          let inferredSubCategoryId = "";
          let inferredHeadingId = "";

          if (current.parent_id) {
            const directParent = accData.find(
              (a) => a.id === current.parent_id,
            );
            if (directParent) {
              if (directParent.gl_account_type === "Heading") {
                inferredHeadingId = directParent.id;
                if (directParent.parent_id) {
                  const subParent = accData.find(
                    (a) => a.id === directParent.parent_id,
                  );
                  if (subParent) {
                    inferredSubCategoryId = subParent.id;
                    if (subParent.parent_id)
                      inferredCategoryId = subParent.parent_id;
                  }
                }
              } else if (directParent.gl_account_type === "Sub-Category") {
                inferredSubCategoryId = directParent.id;
                if (directParent.parent_id)
                  inferredCategoryId = directParent.parent_id;
              } else if (directParent.gl_account_type === "Category") {
                inferredCategoryId = directParent.id;
              }
            }
          }

          setForm({
            code: current.code || "",
            name: current.name || "",
            account_type: current.account_type || "EXPENSE",
            gl_account_type: current.gl_account_type || "Posting",
            category_id: inferredCategoryId,
            sub_category_id: inferredSubCategoryId,
            heading_id: inferredHeadingId,
            gl_no_display_as: current.gl_no_display_as || "",
            vat_rate_id: current.vat_rate_id || "",
            status: current.status || "Active",
            range_start_code: current.range_start_code || "",
            range_end_code: current.range_end_code || "",
          });
        }
      } catch (err) {
        console.error(
          "Failed handling chart of accounts component state initialization.",
          err,
        );
      } finally {
        setLoading(false);
      }
    };

    loadData();
  }, [id, isEditMode]);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
  ) => {
    const { name, value } = e.target;

    if (name === "category_id") {
      setForm((prev) => ({
        ...prev,
        category_id: value,
        sub_category_id: "",
        heading_id: "",
      }));
    } else if (name === "sub_category_id") {
      setForm((prev) => ({
        ...prev,
        sub_category_id: value,
        heading_id: "",
      }));
    } else {
      setForm((prev) => ({ ...prev, [name]: value }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);

    const targetUrl = isEditMode
      ? `/api/finance/accounts/${id}`
      : "/api/finance/accounts";
    const targetMethod = isEditMode ? "PUT" : "POST";

    const submissionForm = { ...form };

    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        submissionForm.category_id,
      );

    if (!isUuid && submissionForm.category_id) {
      const realCategoryRecord = lookupAccounts.find(
        (a) =>
          a.code === submissionForm.category_id &&
          a.gl_account_type === "Category",
      );
      if (realCategoryRecord) {
        submissionForm.category_id = realCategoryRecord.id;
      } else {
        setSaving(false);
        setFormError(
          `Category "${submissionForm.category_id}" was not found as an account in the chart of accounts.`,
        );
        return;
      }
    }

    try {
      const res = await fetch(targetUrl, {
        method: targetMethod,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submissionForm),
      });

      if (res.ok) {
        if (onSuccess) {
          onSuccess();
        } else {
          router.push(`/${slug}/finance/chart-of-accounts`);
          router.refresh();
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        setFormError(
          errData.error ||
            (isEditMode
              ? "The account could not be updated."
              : "The account could not be created."),
        );
      }
    } catch (err) {
      console.error(err);
      setFormError("Something went wrong while saving. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading)
    return (
      <div className={`space-y-4 ${isModal ? "p-5" : "rounded-2xl border border-slate-200/90 bg-white p-6 shadow-2xs dark:border-slate-800 dark:bg-[#11161D]"}`}>
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="grid animate-pulse grid-cols-2 gap-6">
            <div className="h-9 rounded-lg bg-slate-200/80 dark:bg-slate-800" />
            <div className="h-9 rounded-lg bg-slate-200/80 dark:bg-slate-800" />
          </div>
        ))}
      </div>
    );

  const isEndTotal = form.gl_account_type === "End Total";

  const formBody = (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <div className={`grid grid-cols-1 gap-5 md:grid-cols-2 ${isModal ? "overflow-y-auto p-5" : "p-6"}`}>
        {formError && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300 md:col-span-2">
            <Icon icon="tabler:alert-circle" className="mt-0.5 h-4 w-4 shrink-0" />
            {formError}
          </div>
        )}

        {/* Account type (segmented) */}
        <div className="md:col-span-2">
          <span className={labelClass}>
            Account Type <Required />
          </span>
          <div className="grid grid-cols-3 gap-2">
            {ACCOUNT_TYPES.map((type) => {
              const active = form.gl_account_type === type.value;
              return (
                <button
                  key={type.value}
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({ ...prev, gl_account_type: type.value }))
                  }
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-all ${
                    active
                      ? "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-500/20 dark:border-emerald-500 dark:bg-emerald-950/40"
                      : "border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/40 dark:border-slate-700 dark:bg-slate-950 dark:hover:border-emerald-800"
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                      active
                        ? "bg-emerald-600 text-white"
                        : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                    }`}
                  >
                    <Icon icon={type.icon} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0">
                    <span className={`block text-sm font-semibold ${active ? "text-emerald-800 dark:text-emerald-300" : "text-slate-800 dark:text-slate-200"}`}>
                      {type.label}
                    </span>
                    <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {type.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Left: hierarchy */}
        <section className="space-y-3.5 rounded-xl border border-slate-200/90 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-900/40">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            <Icon icon="tabler:hierarchy-2" className="h-4 w-4" />
            Placement
          </h3>

          <div>
            <label htmlFor="category_id" className={labelClass}>
              Category <Required />
            </label>
            <select
              id="category_id"
              name="category_id"
              value={form.category_id}
              onChange={handleChange}
              className={inputClass}
              required
            >
              <option value="">Select Category</option>
              {preData.categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sub_category_id" className={labelClass}>
              Sub Category <Required />
            </label>
            <select
              id="sub_category_id"
              name="sub_category_id"
              value={form.sub_category_id}
              onChange={handleChange}
              disabled={!form.category_id}
              className={inputClass}
              required
            >
              <option value="">Select Sub Category</option>
              {preData.subCategories.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="heading_id" className={labelClass}>
              Heading
            </label>
            <select
              id="heading_id"
              name="heading_id"
              value={form.heading_id}
              onChange={handleChange}
              disabled={!form.sub_category_id}
              className={inputClass}
            >
              <option value="">Select Heading</option>
              {preData.Headings.map((head) => (
                <option key={head.id} value={head.id}>
                  {head.name}
                </option>
              ))}
            </select>
          </div>

          {isEndTotal && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/60 dark:bg-amber-950/20">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                <Icon icon="tabler:sum" className="h-3.5 w-3.5" />
                Sum of G/L range
              </p>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="range_start_code" className={labelClass}>
                    From G/L No.
                  </label>
                  <input
                    id="range_start_code"
                    type="text"
                    name="range_start_code"
                    value={form.range_start_code}
                    onChange={handleChange}
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div>
                  <label htmlFor="range_end_code" className={labelClass}>
                    To G/L No.
                  </label>
                  <input
                    id="range_end_code"
                    type="text"
                    name="range_end_code"
                    value={form.range_end_code}
                    onChange={handleChange}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Right: account details */}
        <section className="space-y-3.5 rounded-xl border border-slate-200/90 p-4 dark:border-slate-800">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            <Icon icon="tabler:file-description" className="h-4 w-4" />
            Account Details
          </h3>

          <div>
            <label htmlFor="name" className={labelClass}>
              Name <Required />
            </label>
            <input
              id="name"
              type="text"
              name="name"
              required
              value={form.name}
              onChange={handleChange}
              placeholder="e.g. Office Supplies"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="code" className={labelClass}>
              G/L No. <Required />
            </label>
            <input
              id="code"
              type="text"
              name="code"
              required
              value={form.code}
              onChange={handleChange}
              placeholder="e.g. 6100"
              className={`${inputClass} font-mono`}
            />
          </div>

          <div>
            <label htmlFor="vat_rate_id" className={labelClass}>
              VAT Rate
            </label>
            <select
              id="vat_rate_id"
              name="vat_rate_id"
              value={form.vat_rate_id}
              onChange={handleChange}
              disabled={isEndTotal}
              className={inputClass}
            >
              <option value="">Select VAT Rate</option>
              {vatRates.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.rate}%)
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className={labelClass}>
              Status <Required />
            </span>
            <div className="flex gap-2">
              {[
                { value: "Active", icon: "tabler:circle-check", on: "border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300" },
                { value: "Suspended", icon: "tabler:player-pause", on: "border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300" },
              ].map((s) => {
                const active = form.status === s.value;
                return (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, status: s.value }))}
                    className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-sm font-semibold transition-colors ${
                      active
                        ? s.on
                        : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400"
                    }`}
                  >
                    <Icon icon={s.icon} className="h-4 w-4" />
                    {s.value}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* Footer */}
      <div className={`flex items-center justify-end gap-2 border-t border-slate-200/90 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/50 ${isModal ? "rounded-b-2xl" : ""}`}>
        <button
          type="button"
          onClick={goBack}
          disabled={saving}
          className="h-9 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:opacity-60"
        >
          <Icon
            icon={saving ? "tabler:loader-2" : isEditMode ? "tabler:device-floppy" : "tabler:plus"}
            className={`h-4 w-4 ${saving ? "animate-spin" : ""}`}
          />
          {saving ? "Saving…" : isEditMode ? "Save Changes" : "Create Account"}
        </button>
      </div>
    </form>
  );

  if (isModal) return formBody;

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
      {formBody}
    </div>
  );
}
