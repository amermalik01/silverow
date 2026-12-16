// app/components/energy/sites/SiteDetailHeader.tsx
// Site record header in the same style as the inventory item header: icon, site number,
// status pill, Edit / Save / Cancel / Close, and a strip of figure cards.

"use client";

import { useState } from "react";
import { Icon } from "@iconify/react";
import { Button } from "@/components/ui/button";
import type { SitesFormData } from "@/types/sites";
import type { SiteTabKey } from "./hooks/useSiteRecord";

interface Props {
  site: SitesFormData;
  isNew?: boolean;
  isEditing?: boolean;
  saving?: boolean;
  canEdit?: boolean;
  canChangeStatus?: boolean;
  onStatusChange: (status: 0 | 1) => Promise<boolean>;
  onEdit?: () => void;
  onSave?: () => void;
  onCancelEdit?: () => void;
  onClose?: () => void;
  /** Figure cards open the matching tab. */
  onOpenTab?: (tab: SiteTabKey) => void;
}

const shortDate = (value?: string | null) => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? null
    : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

export default function SiteDetailHeader({
  site,
  isNew = false,
  isEditing = false,
  saving = false,
  canEdit = true,
  canChangeStatus = true,
  onStatusChange,
  onEdit,
  onSave,
  onCancelEdit,
  onClose,
  onOpenTab,
}: Props) {
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);

  const isActive = site.status === 1;
  const nextStatus: 0 | 1 = isActive ? 0 : 1;

  const handleStatusChange = async () => {
    setStatusLoading(true);

    try {
      const success = await onStatusChange(nextStatus);
      if (success) {
        setStatusModalOpen(false);
      }
    } finally {
      setStatusLoading(false);
    }
  };

  /* Figure cards */
  const primaryMeter = site.meters.find((m) => m.is_primary) ?? site.meters[0];
  const bessKw = site.bess_units.reduce((s, u) => s + (Number(u.capacity_kw) || 0), 0);
  const bessKwh = site.bess_units.reduce((s, u) => s + (Number(u.capacity_kwh) || 0), 0);
  const nextService = site.services
    .map((sv) => sv.next_service_date)
    .filter(Boolean)
    .sort()
    .reverse()[0];
  const nextServiceDays = nextService
    ? Math.round((new Date(nextService).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
    : null;
  const outstanding = site.payment_schedules.reduce(
    (s, p) => s + Math.max(0, (Number(p.amount) || 0) - (Number(p.paid_amount) || 0)),
    0,
  );
  const money = (n: number) => {
    try {
      return new Intl.NumberFormat("en-GB", { style: "currency", currency: site.payment_currency || "GBP" }).format(n);
    } catch {
      return n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
  };

  const cards: {
    title: string;
    value: string;
    subtitle: string;
    icon: string;
    tab: SiteTabKey;
    container: string;
    titleColor: string;
    valueColor: string;
    iconContainer: string;
    decoration: string;
  }[] = [
    {
      title: "Meters",
      value: String(site.meters.length),
      subtitle: primaryMeter?.mpan_no ? `Primary MPAN ${primaryMeter.mpan_no}` : "No meter yet",
      icon: "tabler:gauge",
      tab: "details",
      container:
        "border-blue-200 bg-gradient-to-br from-blue-50 to-sky-50 dark:border-blue-900/50 dark:from-blue-950/40 dark:to-sky-950/20",
      titleColor: "text-blue-700 dark:text-blue-400",
      valueColor: "text-blue-950 dark:text-blue-100",
      iconContainer: "bg-blue-100 text-blue-700 dark:bg-blue-900/60 dark:text-blue-300",
      decoration: "bg-blue-400/10",
    },
    {
      title: "BESS Units",
      value: String(site.bess_units.length),
      subtitle:
        bessKw || bessKwh
          ? [bessKw ? `${bessKw.toLocaleString("en-GB")} kW` : "", bessKwh ? `${bessKwh.toLocaleString("en-GB")} kWh` : ""].filter(Boolean).join(" · ")
          : site.bess_brand_model || "Battery storage",
      icon: "tabler:battery-charging",
      tab: "details",
      container:
        "border-emerald-200 bg-gradient-to-br from-emerald-50 to-teal-50 dark:border-emerald-900/50 dark:from-emerald-950/40 dark:to-teal-950/20",
      titleColor: "text-emerald-700 dark:text-emerald-400",
      valueColor: "text-emerald-950 dark:text-emerald-100",
      iconContainer: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/60 dark:text-emerald-300",
      decoration: "bg-emerald-400/10",
    },
    {
      title: "Next Service",
      value: shortDate(nextService) ?? "—",
      subtitle:
        nextServiceDays === null
          ? `${site.services.length} service ${site.services.length === 1 ? "record" : "records"}`
          : nextServiceDays < 0
            ? `${-nextServiceDays} days overdue`
            : nextServiceDays === 0
              ? "Due today"
              : `In ${nextServiceDays} days`,
      icon: "tabler:tool",
      tab: "service",
      container:
        "border-violet-200 bg-gradient-to-br from-violet-50 to-purple-50 dark:border-violet-900/50 dark:from-violet-950/40 dark:to-purple-950/20",
      titleColor: "text-violet-700 dark:text-violet-400",
      valueColor: "text-violet-950 dark:text-violet-100",
      iconContainer: "bg-violet-100 text-violet-700 dark:bg-violet-900/60 dark:text-violet-300",
      decoration: "bg-violet-400/10",
    },
    {
      title: "Outstanding Payments",
      value: money(outstanding),
      subtitle: `${site.payment_schedules.length} scheduled ${site.payment_schedules.length === 1 ? "payment" : "payments"}`,
      icon: "tabler:receipt-pound",
      tab: "payments",
      container:
        "border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50 dark:border-amber-900/50 dark:from-amber-950/40 dark:to-orange-950/20",
      titleColor: "text-amber-700 dark:text-amber-400",
      valueColor: "text-amber-950 dark:text-amber-100",
      iconContainer: "bg-amber-100 text-amber-700 dark:bg-amber-900/60 dark:text-amber-300",
      decoration: "bg-amber-400/10",
    },
  ];

  const outlineButton =
    "flex h-9 items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800";
  const solidButton =
    "flex h-9 items-center gap-2 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white hover:bg-emerald-900 disabled:opacity-60";

  const title = site.site_name?.trim() || site.site_no?.trim() || (isNew ? "New Energy Site" : "Energy Site");
  const subtitle = [site.distributor_network_operator, site.gsp_uk ? `GSP ${site.gsp_uk}` : ""].filter(Boolean).join(" · ");

  return (
    <>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex flex-col gap-4 px-5 py-3 xl:flex-row xl:items-center xl:justify-between">
          {/* LEFT: icon, site, status */}
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/50">
              <Icon icon="tabler:building-factory-2" className="text-3xl text-emerald-700 dark:text-emerald-400" />
            </div>

            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold text-slate-950 dark:text-white" title={title}>
                {title}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-400">
                  Site No. {site.site_no || (isNew ? "Auto" : "—")}
                </span>
                {site.client_site_no?.trim() && (
                  <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Client Site No. {site.client_site_no}
                  </span>
                )}
                {subtitle && (
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                    <Icon icon="tabler:plug-connected" className="h-3.5 w-3.5" />
                    {subtitle}
                  </span>
                )}
              </div>
            </div>

            {!isNew && (
              <button
                type="button"
                onClick={() => setStatusModalOpen(true)}
                disabled={statusLoading || isEditing || !canChangeStatus}
                title={isActive ? "Click to deactivate" : "Click to activate"}
                className={`group ml-1 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-all duration-200 hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-60 ${
                  isActive
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400 dark:hover:bg-emerald-950/70"
                    : "border-slate-300 bg-slate-100 text-slate-600 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${isActive ? "bg-emerald-500" : "bg-slate-400"}`} />
                <span>{isActive ? "Active" : "Inactive"}</span>
                <Icon icon="lucide:chevron-down" className="h-3 w-3 opacity-50 transition-opacity group-hover:opacity-100" />
              </button>
            )}

            {isNew && (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400">
                New Record
              </span>
            )}
          </div>

          {/* RIGHT: edit / save / cancel / close */}
          <div className="flex flex-wrap items-center gap-2 xl:justify-end">
            {isEditing ? (
              <>
                <button type="button" onClick={onSave} disabled={saving} className={solidButton}>
                  <Icon icon={saving ? "svg-spinners:180-ring-with-bg" : "lucide:save"} className="h-4 w-4" />
                  {saving ? "Saving..." : "Save"}
                </button>
                <button type="button" onClick={onCancelEdit} disabled={saving} className={outlineButton}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                {canEdit && onEdit && (
                  <button type="button" onClick={onEdit} className={outlineButton}>
                    <Icon icon="lucide:pencil" className="text-emerald-600" />
                    Edit
                  </button>
                )}
                {onClose && (
                  <button type="button" onClick={onClose} className={outlineButton}>
                    Close
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {/* Figure strip (existing sites) */}
        {!isNew && (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 px-5 py-3 sm:grid-cols-2 xl:grid-cols-4 dark:border-slate-800">
            {cards.map((card) => (
              <button
                key={card.title}
                type="button"
                onClick={() => onOpenTab?.(card.tab)}
                title={`Open ${card.title.toLowerCase()}`}
                className={`group relative flex items-center gap-3 overflow-hidden rounded-xl border px-3.5 py-2.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${card.container}`}
              >
                <span className={`pointer-events-none absolute -right-5 -top-5 h-16 w-16 rounded-full transition-transform duration-300 group-hover:scale-125 ${card.decoration}`} />
                <span className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${card.iconContainer}`}>
                  <Icon icon={card.icon} className="h-5 w-5" />
                </span>
                <span className="relative min-w-0 flex-1">
                  <span className={`block text-[11px] font-semibold ${card.titleColor}`}>{card.title}</span>
                  <span className={`block truncate text-lg font-bold leading-tight tabular-nums ${card.valueColor}`}>{card.value}</span>
                  <span className="block truncate text-[10px] text-slate-500 dark:text-slate-400">{card.subtitle}</span>
                </span>
                <Icon icon="tabler:arrow-right" className={`relative h-4 w-4 shrink-0 opacity-60 group-hover:opacity-100 ${card.titleColor}`} />
              </button>
            ))}
          </div>
        )}
      </div>

      {statusModalOpen && (
        <div
          role="presentation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="site-status-title"
            className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="p-6">
              <div className="mb-4 flex items-start gap-3">
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                    isActive
                      ? "border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-900 dark:bg-amber-950/40"
                      : "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-900 dark:bg-emerald-950/40"
                  }`}
                >
                  <Icon icon={isActive ? "lucide:power-off" : "lucide:power"} className="text-xl" />
                </div>

                <div>
                  <h3 id="site-status-title" className="text-base font-bold text-slate-900 dark:text-white">
                    {isActive ? "Deactivate Site?" : "Activate Site?"}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">{site.site_no}</p>
                </div>
              </div>

              <p className="text-sm leading-6 text-slate-600 dark:text-slate-400">
                {isActive
                  ? "This site will become inactive. Existing records and historical information will be preserved."
                  : "This site will become active and available for normal operations."}
              </p>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/30">
              <Button type="button" variant="cancel" disabled={statusLoading} onClick={() => setStatusModalOpen(false)}>
                Cancel
              </Button>

              <Button
                type="button"
                disabled={statusLoading}
                onClick={() => void handleStatusChange()}
                className={isActive ? "bg-amber-600 text-white hover:bg-amber-700" : "bg-emerald-700 text-white hover:bg-emerald-800"}
              >
                {statusLoading ? "Updating..." : isActive ? "Deactivate" : "Activate"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}


/* "use client";

import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import { Button } from "@/components/ui/button";
import { SitesFormData } from "@/types/sites";

type MetricProps = {
  site: SitesFormData;
  onSiteUpdated?: (updatedAccount: Partial<SitesFormData>) => void;
};

export default function SiteDetailHeader({ site, onSiteUpdated }: MetricProps) {
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [statusLoading, setStatusLoading] = useState(false);

  const [statusModal, setStatusModal] = useState<{
    isOpen: boolean;
    targetStatus: "active" | "inactive" | null;
  }>({
    isOpen: false,
    targetStatus: null,
  });

  type SiteStatus = "active" | "inactive";

  const currentStatus = Number(site.status) === 1 ? "active" : "inactive";

  const targetStatus = statusModal.targetStatus;

  const isActivating = targetStatus === "active";
  const isDeactivating = targetStatus === "inactive";

  const openStatusModal = (status: "active" | "inactive") => {
    if (status === currentStatus) return;

    setStatusModal({
      isOpen: true,
      targetStatus: status,
    });
  };

  const handleStatusChange = async () => {
    if (!site.id || !targetStatus) return;

    setStatusLoading(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/energy/site/${site.id}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          status: targetStatus,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to update site status.");
      }

      const updatedStatus = targetStatus === "active" ? 1 : 0;

      onSiteUpdated?.({
        ...data.site,
        status: updatedStatus,
      });

      // if (data.site) {
      //   onSiteUpdated?.(data.site);
      // }

      setStatusModal({
        isOpen: false,
        targetStatus: null,
      });
    } catch (err) {
      console.error("Status change error:", err);

      setErrorMessage(
        err instanceof Error ? err.message : "Failed to update site status.",
      );
    } finally {
      setStatusLoading(false);
    }
  };

  return (
    <>
      <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 rounded-xl p-2 mb-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {site.name || "Site"}
                 
              </h2>

              {site.site_no && (
                <div className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 px-2 py-1 rounded text-md font-bold border border-emerald-200 dark:border-emerald-900">
                  Site No. &nbsp;{site.site_no}
                </div>
              )}
            </div>
          </div>

          <div
            className={`grid grid-cols-1 gap-3  ${
              site.id ? "sm:grid-cols-4" : "sm:grid-cols-3"
            }`}
          >
            {site.id && (
              <div className="flex items-center justify-end pr-8">
                <button
                  type="button"
                  onClick={() =>
                    openStatusModal(
                      currentStatus === "active" ? "inactive" : "active",
                    )
                  }
                  disabled={statusLoading}
                  title={
                    currentStatus === "active"
                      ? "Click to deactivate"
                      : "Click to activate"
                  }
                  className={`group inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-full capitalize border transition-all duration-200 hover:shadow-sm disabled:opacity-60 ${
                    currentStatus === "active"
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-900 dark:hover:bg-emerald-950/70"
                      : "bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 dark:hover:bg-slate-700"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      currentStatus === "active"
                        ? "bg-emerald-500"
                        : "bg-slate-400"
                    }`}
                  />

                  <span>
                    {currentStatus === "active" ? "Active" : "Inactive"}
                  </span>

                  <Icon
                    icon="lucide:chevron-down"
                    className="w-3 h-3 opacity-50 group-hover:opacity-100 transition-opacity"
                  />
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {statusModal.isOpen && targetStatus && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">

            <div className="p-6 pb-4">
              <div className="flex items-start gap-4">
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${
                    isActivating
                      ? "border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
                      : "border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400"
                  }`}
                >
                  <Icon
                    icon={isActivating ? "lucide:power" : "lucide:power-off"}
                    className="w-5 h-5"
                  />
                </div>

                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {isActivating ? "Activate Site?" : "Deactivate Site?"}
                  </h3>

                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {site.site_no || "This Site"}
                  </p>
                </div>
              </div>
            </div>


            <div className="px-6 pb-5">
              <div
                className={`rounded-xl border p-4 ${
                  isActivating
                    ? "border-emerald-100 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                    : "border-amber-100 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/20"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        currentStatus === "active"
                          ? "bg-emerald-500"
                          : "bg-slate-400"
                      }`}
                    />
                    {currentStatus}
                  </div>

                  <Icon
                    icon="lucide:arrow-right"
                    className="w-3.5 h-3.5 text-slate-400"
                  />

                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        isActivating ? "bg-emerald-500" : "bg-slate-400"
                      }`}
                    />
                    {targetStatus}
                  </div>
                </div>

                <p className="mt-3 text-xs leading-5 text-slate-600 dark:text-slate-400">
                  {isActivating
                    ? "This Site will become active and can be used in normal transactions."
                    : "This Site will become inactive. Existing historical transactions and records will remain preserved."}
                </p>
              </div>
            </div>


            <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/70 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/30">
              <Button
                type="button"
                variant="cancel"
                disabled={statusLoading}
                onClick={() =>
                  setStatusModal({
                    isOpen: false,
                    targetStatus: null,
                  })
                }
              >
                Cancel
              </Button>

              <Button
                type="button"
                disabled={statusLoading}
                onClick={handleStatusChange}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg shadow-sm transition-colors ${
                  isActivating
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-slate-600 hover:bg-slate-700"
                }`}
              >
                {statusLoading ? (
                  <>
                    <Icon
                      icon="svg-spinners:180-ring-with-bg"
                      className="w-3.5 h-3.5"
                    />
                    Updating...
                  </>
                ) : (
                  <>
                    <Icon
                      icon={isActivating ? "lucide:power" : "lucide:power-off"}
                      className="w-3.5 h-3.5"
                    />
                    {isActivating ? "Activate Site" : "Deactivate Site"}
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
} */
