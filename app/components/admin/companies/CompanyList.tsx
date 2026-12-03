// app/components/admin/companies/CompanyList.tsx
//
// Super admin company listing — same look as the Items / Parties listings:
// themed header, KPI tiles, status tabs, search and a green-banded table.

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@iconify/react";

import Breadcrumbs from "@/app/components/layout/shared/breadcrumb/BreadcrumbComp";
import { GeneralConfirmModal } from "@/app/components/shared/modals/GeneralConfirmModal";

export interface AdminCompany {
  id: string;
  name: string;
  slug: string;
  plan: "free" | "pro" | "enterprise";
  status: "active" | "suspended";
  created_at: string;
  updated_at: string;
  user_count?: number;
  admin_email?: string | null;
  admin_name?: string | null;
  inventory_system?: string | null;
  costing_method?: string | null;
}

type StatusFilter = "all" | "active" | "suspended";
type PlanFilter = "all" | AdminCompany["plan"];

const STATUS_TABS: { key: StatusFilter; label: string; icon: string }[] = [
  { key: "all", label: "All Companies", icon: "tabler:building-community" },
  { key: "active", label: "Active", icon: "tabler:circle-check" },
  { key: "suspended", label: "Suspended", icon: "tabler:player-pause" },
];

export const PLAN_STYLES: Record<string, string> = {
  free: "bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300",
  pro: "bg-sky-50 text-sky-700 ring-sky-600/20 dark:bg-sky-950/50 dark:text-sky-300",
  enterprise:
    "bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-950/50 dark:text-violet-300",
};

function formatDate(value?: string) {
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

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}

export default function CompanyList() {
  const router = useRouter();

  const [companies, setCompanies] = useState<AdminCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [status, setStatus] = useState<StatusFilter>("all");
  const [plan, setPlan] = useState<PlanFilter>("all");
  const [search, setSearch] = useState("");

  const [deleteTarget, setDeleteTarget] = useState<AdminCompany | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/admin/companies", { cache: "no-store" });
      const data = await res.json().catch(() => null);
      if (!res.ok || !Array.isArray(data)) {
        throw new Error(data?.error || "Failed to load companies.");
      }
      setCompanies(data as AdminCompany[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load companies.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const counts = useMemo(() => {
    const active = companies.filter((c) => c.status === "active").length;
    const users = companies.reduce((s, c) => s + (Number(c.user_count) || 0), 0);
    const paid = companies.filter((c) => c.plan !== "free").length;
    return {
      total: companies.length,
      active,
      suspended: companies.length - active,
      users,
      paid,
    };
  }, [companies]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (status !== "all" && c.status !== status) return false;
      if (plan !== "all" && c.plan !== plan) return false;
      if (!q) return true;
      return [c.name, c.slug, c.admin_email, c.admin_name]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [companies, status, plan, search]);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/admin/companies/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || "Failed to delete company.");
      setNotice(`"${deleteTarget.name}" was deleted.`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete company.");
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const kpis = [
    {
      label: "Total Companies",
      value: counts.total,
      hint: `${counts.paid} on paid plans`,
      icon: "tabler:building-community",
      tone: "from-emerald-50 border-emerald-200/80 text-emerald-700 dark:from-emerald-950/40 dark:border-emerald-900/60 dark:text-emerald-400",
    },
    {
      label: "Active",
      value: counts.active,
      hint: "Can sign in and work",
      icon: "tabler:circle-check",
      tone: "from-sky-50 border-sky-200/80 text-sky-700 dark:from-sky-950/40 dark:border-sky-900/60 dark:text-sky-400",
    },
    {
      label: "Suspended",
      value: counts.suspended,
      hint: "Access paused",
      icon: "tabler:player-pause",
      tone: "from-amber-50 border-amber-200/80 text-amber-700 dark:from-amber-950/40 dark:border-amber-900/60 dark:text-amber-400",
    },
    {
      label: "Total Users",
      value: counts.users,
      hint: "Across all companies",
      icon: "tabler:users",
      tone: "from-violet-50 border-violet-200/80 text-violet-700 dark:from-violet-950/40 dark:border-violet-900/60 dark:text-violet-400",
    },
  ];

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: "Companies" }]} />

      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex items-center gap-3.5">
          <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm sm:flex">
            <Icon icon="tabler:building-skyscraper" className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
              Companies
            </h1>
            <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
              Manage tenants, plans and access across the platform.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-800 shadow-2xs transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Icon
              icon="tabler:refresh"
              className={`h-4.5 w-4.5 text-emerald-700 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
          <Link
            href="/admin/companies/new"
            className="flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900"
          >
            <Icon icon="tabler:plus" className="h-4.5 w-4.5" />
            New Company
          </Link>
        </div>
      </div>

      {/* KPI tiles */}
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className={`rounded-2xl border bg-gradient-to-br to-white p-4 dark:to-[#11161D] ${k.tone}`}
          >
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
              <Icon icon={k.icon} className="h-4 w-4" />
              {k.label}
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
              {loading ? "…" : k.value.toLocaleString()}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{k.hint}</p>
          </div>
        ))}
      </div>

      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <Icon icon="tabler:circle-check" className="h-4.5 w-4.5" />
          {notice}
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <span className="flex items-center gap-2">
            <Icon icon="tabler:alert-triangle" className="h-4.5 w-4.5" />
            {error}
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="text-xs font-semibold underline"
          >
            Retry
          </button>
        </div>
      )}

      {/* Listing card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex flex-col gap-2 border-b border-slate-200/90 px-4 pt-2 dark:border-slate-800 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex gap-1 overflow-x-auto">
            {STATUS_TABS.map((tab) => {
              const active = status === tab.key;
              const count =
                tab.key === "all"
                  ? counts.total
                  : tab.key === "active"
                    ? counts.active
                    : counts.suspended;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatus(tab.key)}
                  className={`-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-semibold transition-colors ${
                    active
                      ? "border-emerald-600 text-emerald-700 dark:border-emerald-500 dark:text-emerald-400"
                      : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  <Icon
                    icon={tab.icon}
                    className={`h-4.5 w-4.5 ${active ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400"}`}
                  />
                  {tab.label}
                  <span
                    className={`rounded-full px-1.5 text-[11px] font-bold ${
                      active
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                        : "bg-slate-100 text-slate-500 dark:bg-slate-800"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-2.5">
            <div className="relative">
              <Icon
                icon="tabler:search"
                className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name, subdomain, admin…"
                className="h-9 w-64 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
            </div>
            <select
              value={plan}
              onChange={(e) => setPlan(e.target.value as PlanFilter)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-800 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="all">All plans</option>
              <option value="free">Free</option>
              <option value="pro">Pro</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead>
              <tr className="bg-emerald-800 text-[11px] font-semibold uppercase tracking-wide text-emerald-50 dark:bg-emerald-900">
                <th className="px-4 py-3">Company</th>
                <th className="px-4 py-3">Subdomain</th>
                <th className="px-4 py-3">Company Admin</th>
                <th className="px-4 py-3 text-center">Users</th>
                <th className="px-4 py-3">Plan</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading && companies.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-14 text-center text-slate-500">
                    <Icon icon="tabler:loader-2" className="mx-auto mb-2 h-6 w-6 animate-spin text-emerald-600" />
                    Loading companies…
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-14 text-center text-slate-500">
                    <Icon icon="tabler:building-off" className="mx-auto mb-2 h-8 w-8 text-emerald-300" />
                    {companies.length === 0
                      ? "No companies yet. Create the first one with New Company."
                      : "No companies match these filters."}
                  </td>
                </tr>
              ) : (
                visible.map((c, index) => (
                  <tr
                    key={c.id}
                    onClick={() => router.push(`/admin/companies/${c.id}/edit`)}
                    className={`cursor-pointer transition-colors hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 ${
                      index % 2 === 1 ? "bg-slate-50/60 dark:bg-slate-900/40" : ""
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-100 to-emerald-200 text-xs font-bold text-emerald-800 dark:from-emerald-950 dark:to-emerald-900 dark:text-emerald-300">
                          {initials(c.name)}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-emerald-800 dark:text-emerald-400">
                            {c.name}
                          </span>
                          {c.inventory_system && (
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                              {c.inventory_system} · {c.costing_method?.replace(/_/g, " ")}
                            </span>
                          )}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {c.slug}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {c.admin_email ? (
                        <span className="block min-w-0">
                          <span className="block truncate text-slate-800 dark:text-slate-200">
                            {c.admin_name || "—"}
                          </span>
                          <span className="block truncate text-[11px] text-slate-500">
                            {c.admin_email}
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                      {c.user_count ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ring-1 ring-inset ${PLAN_STYLES[c.plan] ?? PLAN_STYLES.free}`}
                      >
                        {c.plan}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
                          c.status === "active"
                            ? "bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-950/50 dark:text-emerald-400"
                            : "bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-950/50 dark:text-amber-400"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${c.status === "active" ? "bg-emerald-500" : "bg-amber-500"}`}
                        />
                        {c.status === "active" ? "Active" : "Suspended"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400">
                      {formatDate(c.created_at)}
                    </td>
                    <td className="px-4 py-3">
                      <div
                        className="flex justify-end gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Link
                          href={`/admin/companies/${c.id}/edit`}
                          title="Open company"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
                        >
                          <Icon icon="tabler:edit" className="h-4 w-4" />
                        </Link>
                        <button
                          type="button"
                          title="Delete company"
                          onClick={() => setDeleteTarget(c)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-600 transition hover:bg-red-100 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400"
                        >
                          <Icon icon="tabler:trash" className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-slate-200/90 px-4 py-2.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>
            Showing <strong className="text-slate-700 dark:text-slate-200">{visible.length}</strong> of{" "}
            {companies.length} companies
          </span>
          <span className="hidden sm:inline">Click a row to open the company.</span>
        </div>
      </div>

      <GeneralConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Company"
        message={`Delete "${deleteTarget?.name ?? ""}"? This removes the company and all of its data, and can't be undone.`}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
        loading={deleting}
      />
    </div>
  );
}
