// app/components/admin/companies/CompanyRecord.tsx
//
// Super admin company form — one component for "new" and "edit", built on
// the Items record pattern: header card (icon, editable name, badges,
// actions) + underline tabs with medium-width field rows.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import {
  cardClass,
  sectionHeaderClass,
  sectionIconClass,
  fieldRowClass,
  fieldLabelClass,
  fieldInputClass,
  errorTextClass,
  getInputClass,
  tableHeadRowClass,
} from "@/app/components/inventory/items/tabs/itemStyles";
import { PLAN_STYLES } from "./CompanyList";

type Plan = "free" | "pro" | "enterprise";
type Status = "active" | "suspended";
type TabKey = "general" | "inventory" | "admin";

type CompanyForm = {
  name: string;
  slug: string;
  plan: Plan;
  status: Status;
  inventorySystem: string;
  costingMethod: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
};

type CompanyUser = {
  id: string;
  name: string | null;
  email: string;
  role: string | null;
  created_at: string | null;
};

const EMPTY: CompanyForm = {
  name: "",
  slug: "",
  plan: "free",
  status: "active",
  inventorySystem: "PERIODIC",
  costingMethod: "FIFO",
  adminName: "",
  adminEmail: "",
  adminPassword: "",
};

const INVENTORY_SYSTEMS = [
  { value: "PERIODIC", label: "Periodic", hint: "Stock is valued at period end." },
  { value: "PERPETUAL", label: "Perpetual", hint: "Stock and cost update with every movement." },
];

const COSTING_METHODS = [
  { value: "FIFO", label: "FIFO (First in, first out)" },
  { value: "LIFO", label: "LIFO (Last in, first out)" },
  { value: "WEIGHTED_AVERAGE", label: "Weighted Average" },
  { value: "STANDARD", label: "Standard Cost" },
];

const DOMAIN = ".silvin.com";

function toSlug(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function generatePassword() {
  const chars =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const values = new Uint32Array(14);
  crypto.getRandomValues(values);
  return Array.from(values, (v) => chars[v % chars.length]).join("");
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
}

const solidButton =
  "inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-2xs transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50";
const outlineButton =
  "inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

export default function CompanyRecord({ id }: { id?: string }) {
  const router = useRouter();
  const isNew = !id;

  const [form, setForm] = useState<CompanyForm>(EMPTY);
  const [original, setOriginal] = useState<CompanyForm>(EMPTY);
  const [meta, setMeta] = useState<{ created_at?: string; updated_at?: string }>({});
  const [users, setUsers] = useState<CompanyUser[]>([]);

  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [isEditing, setIsEditing] = useState(isNew);
  const [editingName, setEditingName] = useState(isNew);
  const [autoSlug, setAutoSlug] = useState(true);
  const [showPassword, setShowPassword] = useState(false);

  const [activeTab, setActiveTab] = useState<TabKey>("general");
  const [errors, setErrors] = useState<Partial<Record<keyof CompanyForm, string>>>({});
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");

  const disabled = !isEditing || saving;

  /* ---------- load (edit) ---------- */
  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setErrorMessage("");
    try {
      const res = await fetch(`/api/admin/companies/${id}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Failed to load company.");

      const c = data.company ?? {};
      const next: CompanyForm = {
        ...EMPTY,
        name: c.name ?? "",
        slug: c.slug ?? "",
        plan: (c.plan as Plan) ?? "free",
        status: (c.status as Status) ?? "active",
        inventorySystem: c.inventory_system ?? "PERIODIC",
        costingMethod: c.costing_method ?? "FIFO",
      };
      setForm(next);
      setOriginal(next);
      setMeta({ created_at: c.created_at, updated_at: c.updated_at });
      setUsers(Array.isArray(data.users) ? data.users : []);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to load company.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  /* ---------- helpers ---------- */
  const set = <K extends keyof CompanyForm>(key: K, value: CompanyForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const setName = (value: string) => {
    setForm((prev) => ({
      ...prev,
      name: value,
      slug: isNew && autoSlug ? toSlug(value) : prev.slug,
    }));
    setErrors((prev) => ({ ...prev, name: undefined, slug: undefined }));
  };

  const validate = () => {
    const next: Partial<Record<keyof CompanyForm, string>> = {};
    if (!form.name.trim()) next.name = "Company name is required.";
    if (isNew) {
      if (!form.slug.trim()) next.slug = "Subdomain is required.";
      else if (!/^[a-z0-9-]+$/.test(form.slug))
        next.slug = "Use lowercase letters, numbers and hyphens only.";
      if (!form.adminName.trim()) next.adminName = "Admin name is required.";
      if (!form.adminEmail.trim()) next.adminEmail = "Admin email is required.";
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.adminEmail.trim()))
        next.adminEmail = "Enter a valid email address.";
      if (form.adminPassword.length < 8)
        next.adminPassword = "Password must be at least 8 characters.";
    }
    setErrors(next);

    const first = Object.keys(next)[0] as keyof CompanyForm | undefined;
    if (first) {
      if (first === "name") setEditingName(true);
      else if (first.startsWith("admin")) setActiveTab("admin");
      else setActiveTab("general");
    }
    return !first;
  };

  const tabHasError = (tab: TabKey) =>
    Object.entries(errors).some(([key, msg]) => {
      if (!msg) return false;
      if (tab === "admin") return key.startsWith("admin");
      if (tab === "general") return key === "slug";
      return false;
    });

  /* ---------- save ---------- */
  const handleSave = async () => {
    if (!validate()) return;
    setSaving(true);
    setErrorMessage("");

    try {
      const res = isNew
        ? await fetch("/api/admin/companies", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: form.name.trim(),
              slug: form.slug.trim(),
              plan: form.plan,
              inventorySystem: form.inventorySystem,
              costingMethod: form.costingMethod,
              adminName: form.adminName.trim(),
              adminEmail: form.adminEmail.trim(),
              adminPassword: form.adminPassword,
            }),
          })
        : await fetch(`/api/admin/companies/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: form.name.trim(),
              plan: form.plan,
              status: form.status,
            }),
          });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Something went wrong.");

      if (isNew) {
        router.push("/admin/companies");
        router.refresh();
        return;
      }

      setOriginal(form);
      setIsEditing(false);
      setEditingName(false);
      setMeta((m) => ({ ...m, updated_at: data?.updated_at ?? m.updated_at }));
      setNotice("Company updated.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    if (isNew) {
      router.push("/admin/companies");
      return;
    }
    setForm(original);
    setErrors({});
    setErrorMessage("");
    setIsEditing(false);
    setEditingName(false);
  };

  const tabs: { key: TabKey; label: string; icon: string }[] = useMemo(
    () => [
      { key: "general", label: "General", icon: "tabler:building" },
      { key: "inventory", label: "Inventory Settings", icon: "tabler:packages" },
      {
        key: "admin",
        label: isNew ? "Company Admin" : `Users (${users.length})`,
        icon: isNew ? "tabler:user-shield" : "tabler:users",
      },
    ],
    [isNew, users.length],
  );

  const inventoryHint = INVENTORY_SYSTEMS.find((s) => s.value === form.inventorySystem)?.hint;

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-sm text-slate-500">
        <Icon icon="tabler:loader-2" className="h-5 w-5 animate-spin text-emerald-600" />
        Loading company…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Companies", href: "/admin/companies" },
          { label: isNew ? "New Company" : form.name || original.name },
        ]}
      />

      {/* ================= Header card ================= */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex flex-col gap-4 px-5 py-3 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/50">
              <Icon icon="tabler:building-skyscraper" className="text-3xl text-emerald-700 dark:text-emerald-400" />
            </div>

            <div className="min-w-0">
              {editingName && isEditing ? (
                <div>
                  <div className="flex items-center gap-2">
                    <input
                      autoFocus
                      value={form.name}
                      onChange={(e) => setName(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.key === "Enter" || e.key === "Escape") && form.name.trim()) {
                          setEditingName(false);
                        }
                      }}
                      placeholder="Company name"
                      aria-label="Company name"
                      maxLength={150}
                      className={`h-9 w-[min(28rem,70vw)] rounded-md border bg-white px-3 text-base font-semibold text-slate-900 outline-none focus:ring-2 dark:bg-slate-950 dark:text-slate-100 ${
                        errors.name
                          ? "border-red-400 focus:border-red-500 focus:ring-red-100"
                          : "border-emerald-300 focus:border-emerald-600 focus:ring-emerald-100"
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setEditingName(false)}
                      disabled={!form.name.trim()}
                      title="Finish editing"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-100 text-emerald-700 hover:bg-emerald-200 disabled:opacity-40"
                    >
                      <Icon icon="lucide:check" />
                    </button>
                  </div>
                  {errors.name && <p className="mt-1 text-xs text-red-600">{errors.name}</p>}
                </div>
              ) : (
                <div className="flex min-w-0 items-center gap-2">
                  <h1
                    className="truncate text-xl font-bold text-slate-950 dark:text-white"
                    title={form.name}
                  >
                    {form.name || "New Company"}
                  </h1>
                  {isEditing && (
                    <button
                      type="button"
                      onClick={() => setEditingName(true)}
                      title="Edit company name"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-emerald-50 hover:text-emerald-700"
                    >
                      <Icon icon="lucide:pencil" />
                    </button>
                  )}
                </div>
              )}

              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-400">
                  {form.slug || "subdomain"}
                  {DOMAIN}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ring-1 ring-inset ${PLAN_STYLES[form.plan]}`}
                >
                  {form.plan} plan
                </span>
                {!isNew && meta.created_at && (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                    <Icon icon="tabler:calendar" className="h-3.5 w-3.5" />
                    Since {formatDate(meta.created_at)}
                  </span>
                )}
              </div>
            </div>

            {!isNew && (
              <span
                className={`ml-1 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                  form.status === "active"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
                    : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${form.status === "active" ? "bg-emerald-500" : "bg-amber-500"}`}
                />
                {form.status === "active" ? "Active" : "Suspended"}
              </span>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2 xl:justify-end">
            {isEditing ? (
              <>
                <button type="button" onClick={() => void handleSave()} disabled={saving} className={solidButton}>
                  <Icon
                    icon={saving ? "svg-spinners:180-ring-with-bg" : isNew ? "tabler:building-plus" : "lucide:save"}
                    className="h-4 w-4"
                  />
                  {saving ? (isNew ? "Creating..." : "Saving...") : isNew ? "Create Company" : "Save"}
                </button>
                <button type="button" onClick={handleCancel} disabled={saving} className={outlineButton}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button type="button" onClick={() => setIsEditing(true)} className={outlineButton}>
                  <Icon icon="lucide:pencil" className="text-emerald-600" />
                  Edit
                </button>
                <button type="button" onClick={() => router.push("/admin/companies")} className={outlineButton}>
                  Close
                </button>
              </>
            )}
          </div>
        </div>

        {/* KPI strip (existing companies) */}
        {!isNew && (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 px-5 py-3 sm:grid-cols-3 dark:border-slate-800">
            {[
              {
                title: "Users",
                value: String(users.length),
                sub: `${users.filter((u) => u.role === "admin").length} admin(s)`,
                icon: "tabler:users",
                tone: "border-emerald-200 bg-emerald-50/60 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-400",
              },
              {
                title: "Inventory",
                value: form.inventorySystem === "PERPETUAL" ? "Perpetual" : "Periodic",
                sub: COSTING_METHODS.find((m) => m.value === form.costingMethod)?.label ?? form.costingMethod,
                icon: "tabler:packages",
                tone: "border-sky-200 bg-sky-50/60 text-sky-700 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-400",
              },
              {
                title: "Last Updated",
                value: formatDate(meta.updated_at),
                sub: `Created ${formatDate(meta.created_at)}`,
                icon: "tabler:clock-edit",
                tone: "border-violet-200 bg-violet-50/60 text-violet-700 dark:border-violet-900 dark:bg-violet-950/30 dark:text-violet-400",
              },
            ].map((card) => (
              <div key={card.title} className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 ${card.tone}`}>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/80 dark:bg-slate-900/60">
                  <Icon icon={card.icon} className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[11px] font-semibold">{card.title}</span>
                  <span className="block truncate text-lg font-bold leading-tight text-slate-900 dark:text-white">
                    {card.value}
                  </span>
                  <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">{card.sub}</span>
                </span>
              </div>
            ))}
          </div>
        )}

        {errorMessage && (
          <div className="mx-5 mb-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
            <strong>Error:</strong> {errorMessage}
          </div>
        )}
        {notice && (
          <div className="mx-5 mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
            {notice}
          </div>
        )}
      </div>

      {/* ================= Tabs ================= */}
      <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="-mb-px flex flex-wrap gap-1 border-b border-slate-200 pb-px dark:border-slate-800">
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`-mb-px flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-xs font-medium transition-all ${
                  active
                    ? "border-emerald-600 font-semibold text-emerald-600"
                    : "border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                }`}
              >
                <Icon icon={tab.icon} className={`h-4 w-4 ${active ? "text-emerald-600" : "text-slate-400"}`} />
                {tab.label}
                {tabHasError(tab.key) && <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />}
              </button>
            );
          })}
        </div>

        <div className="pt-6">
          {/* ---------- General ---------- */}
          {activeTab === "general" && (
            <div className={cardClass}>
              <h3 className={sectionHeaderClass}>
                <Icon icon="tabler:building" className={sectionIconClass} />
                Company Details
              </h3>
              <div className="space-y-3">
                <div className={fieldRowClass}>
                  <label className={fieldLabelClass}>Company Name</label>
                  <div className={fieldInputClass}>
                    <input
                      value={form.name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={disabled}
                      maxLength={150}
                      placeholder="Acme Ltd"
                      className={getInputClass(Boolean(errors.name), disabled)}
                    />
                    {errors.name && <p className={errorTextClass}>{errors.name}</p>}
                  </div>
                </div>

                <div className={fieldRowClass}>
                  <label className={fieldLabelClass}>Subdomain</label>
                  <div className={fieldInputClass}>
                    <div className="flex items-center gap-2">
                      <input
                        value={form.slug}
                        onChange={(e) => {
                          setAutoSlug(false);
                          set("slug", toSlug(e.target.value));
                        }}
                        disabled={!isNew || disabled}
                        placeholder="acme"
                        className={`${getInputClass(Boolean(errors.slug), !isNew || disabled)} font-mono`}
                      />
                      <span className="shrink-0 font-mono text-xs text-slate-500">{DOMAIN}</span>
                    </div>
                    {errors.slug ? (
                      <p className={errorTextClass}>{errors.slug}</p>
                    ) : (
                      <p className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                        {isNew ? (
                          <>
                            {autoSlug ? "Filled in from the company name." : "Set manually."}
                            {!autoSlug && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAutoSlug(true);
                                  set("slug", toSlug(form.name));
                                }}
                                className="font-semibold text-emerald-700 hover:underline"
                              >
                                Reset to automatic
                              </button>
                            )}
                          </>
                        ) : (
                          "The subdomain can't be changed after creation."
                        )}
                      </p>
                    )}
                  </div>
                </div>

                <div className={fieldRowClass}>
                  <label className={fieldLabelClass}>Plan</label>
                  <div className={fieldInputClass}>
                    <select
                      value={form.plan}
                      onChange={(e) => set("plan", e.target.value as Plan)}
                      disabled={disabled}
                      className={getInputClass(false, disabled)}
                    >
                      <option value="free">Free</option>
                      <option value="pro">Pro</option>
                      <option value="enterprise">Enterprise</option>
                    </select>
                  </div>
                </div>

                {!isNew && (
                  <div className={fieldRowClass}>
                    <label className={fieldLabelClass}>Status</label>
                    <div className={fieldInputClass}>
                      <div className="flex gap-2">
                        {(["active", "suspended"] as Status[]).map((s) => {
                          const on = form.status === s;
                          return (
                            <button
                              key={s}
                              type="button"
                              disabled={disabled}
                              onClick={() => set("status", s)}
                              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${
                                on
                                  ? s === "active"
                                    ? "border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                                    : "border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                                  : "border-slate-200 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                              } ${disabled && !on ? "opacity-50" : ""}`}
                            >
                              <Icon
                                icon={s === "active" ? "tabler:circle-check" : "tabler:player-pause"}
                                className="h-4 w-4"
                              />
                              {s === "active" ? "Active" : "Suspended"}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        Suspended companies keep their data but their users can&apos;t work in it.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ---------- Inventory settings ---------- */}
          {activeTab === "inventory" && (
            <div className={cardClass}>
              <h3 className={sectionHeaderClass}>
                <Icon icon="tabler:packages" className={sectionIconClass} />
                Inventory Settings
              </h3>
              {!isNew && (
                <div className="mb-3 flex max-w-[520px] items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300">
                  <Icon icon="tabler:info-circle" className="mt-0.5 h-4 w-4 shrink-0" />
                  These are set when the company is created and can&apos;t be changed here.
                </div>
              )}
              <div className="space-y-3">
                <div className={fieldRowClass}>
                  <label className={fieldLabelClass}>Inventory System</label>
                  <div className={fieldInputClass}>
                    <select
                      value={form.inventorySystem}
                      onChange={(e) => set("inventorySystem", e.target.value)}
                      disabled={!isNew || disabled}
                      className={getInputClass(false, !isNew || disabled)}
                    >
                      {INVENTORY_SYSTEMS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    {inventoryHint && <p className="mt-0.5 text-[11px] text-slate-500">{inventoryHint}</p>}
                  </div>
                </div>
                <div className={fieldRowClass}>
                  <label className={fieldLabelClass}>Costing Method</label>
                  <div className={fieldInputClass}>
                    <select
                      value={form.costingMethod}
                      onChange={(e) => set("costingMethod", e.target.value)}
                      disabled={!isNew || disabled}
                      className={getInputClass(false, !isNew || disabled)}
                    >
                      {COSTING_METHODS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ---------- Company admin (new) ---------- */}
          {activeTab === "admin" && isNew && (
            <div className={cardClass}>
              <h3 className={sectionHeaderClass}>
                <Icon icon="tabler:user-shield" className={sectionIconClass} />
                Initial Company Admin
              </h3>
              <div className="space-y-3">
                <div className={fieldRowClass}>
                  <label className={fieldLabelClass}>Admin Name</label>
                  <div className={fieldInputClass}>
                    <input
                      value={form.adminName}
                      onChange={(e) => set("adminName", e.target.value)}
                      disabled={disabled}
                      placeholder="John Doe"
                      className={getInputClass(Boolean(errors.adminName), disabled)}
                    />
                    {errors.adminName && <p className={errorTextClass}>{errors.adminName}</p>}
                  </div>
                </div>
                <div className={fieldRowClass}>
                  <label className={fieldLabelClass}>Admin Email</label>
                  <div className={fieldInputClass}>
                    <input
                      type="email"
                      value={form.adminEmail}
                      onChange={(e) => set("adminEmail", e.target.value)}
                      disabled={disabled}
                      placeholder="admin@company.com"
                      className={getInputClass(Boolean(errors.adminEmail), disabled)}
                    />
                    {errors.adminEmail && <p className={errorTextClass}>{errors.adminEmail}</p>}
                  </div>
                </div>
                <div className={fieldRowClass}>
                  <label className={fieldLabelClass}>Initial Password</label>
                  <div className={fieldInputClass}>
                    <div className="flex items-center gap-1.5">
                      <div className="relative min-w-0 flex-1">
                        <input
                          type={showPassword ? "text" : "password"}
                          value={form.adminPassword}
                          onChange={(e) => set("adminPassword", e.target.value)}
                          disabled={disabled}
                          autoComplete="new-password"
                          minLength={8}
                          className={`${getInputClass(Boolean(errors.adminPassword), disabled)} pr-9 font-mono`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          title={showPassword ? "Hide password" : "Show password"}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        >
                          <Icon icon={showPassword ? "tabler:eye-off" : "tabler:eye"} className="h-4 w-4" />
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          set("adminPassword", generatePassword());
                          setShowPassword(true);
                        }}
                        title="Generate a strong password"
                        className="flex h-[34px] shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
                      >
                        <Icon icon="tabler:wand" className="h-4 w-4" />
                        Generate
                      </button>
                    </div>
                    {errors.adminPassword ? (
                      <p className={errorTextClass}>{errors.adminPassword}</p>
                    ) : (
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        At least 8 characters. Give this password to the company owner.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ---------- Users (existing) ---------- */}
          {activeTab === "admin" && !isNew && (
            <div className={cardClass}>
              <h3 className={sectionHeaderClass}>
                <Icon icon="tabler:users" className={sectionIconClass} />
                Company Users
              </h3>
              {users.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-sm text-slate-500 dark:border-slate-800">
                  No users found for this company.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200/80 dark:border-slate-800">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className={tableHeadRowClass}>
                        <th className="px-3 py-2">Name</th>
                        <th className="px-3 py-2">Email</th>
                        <th className="px-3 py-2">Role</th>
                        <th className="px-3 py-2">Added</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {users.map((u) => (
                        <tr key={u.id}>
                          <td className="px-3 py-2 font-medium text-slate-800 dark:text-slate-200">{u.name || "—"}</td>
                          <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{u.email}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${
                                u.role === "admin"
                                  ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400"
                                  : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                              }`}
                            >
                              {u.role || "user"}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-500">{formatDate(u.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
