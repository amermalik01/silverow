// app/components/energy/sites/SiteRecord.tsx
// Energy site record: same layout as the inventory item record (header with actions
// and figure cards, then a card with icon tabs).

"use client";

import { Icon } from "@iconify/react";
import { useRouter } from "next/navigation";

import Breadcrumbs from "../../layout/shared/breadcrumb/BreadcrumbComp";

import SiteDetailHeader from "./SiteDetailHeader";
import SiteDetailsTab from "./tabs/SiteDetailsTab";
import SiteServiceTab from "./tabs/SiteServiceTab";
import SitePaymentsTab from "./tabs/SitePaymentsTab";

import { useSiteRecord, type SiteTabKey } from "./hooks/useSiteRecord";

interface Props {
  id: string;
  slug: string;
  isReadonly?: boolean;
}

const tabs: { key: SiteTabKey; label: string; icon: string }[] = [
  { key: "details", label: "Site Details", icon: "tabler:building-factory-2" },
  { key: "service", label: "Site Service", icon: "tabler:tool" },
  { key: "payments", label: "Payments", icon: "tabler:receipt-pound" },
];

/** Which tab a form error belongs to. */
function tabOfError(key: string): SiteTabKey {
  if (key.startsWith("services") || key.startsWith("service_"))
    return "service";
  if (
    key.startsWith("payment_") ||
    key.startsWith("contract_") ||
    key === "allow_partial_payments"
  )
    return "payments";
  return "details";
}

export default function SiteRecord({ id, slug }: Props) {
  const router = useRouter();

  const {
    site,
    setSiteRec,
    activeTab,
    setActiveTab,
    isNew,
    isEditing,
    loading,
    saving,
    formErrors,
    effectiveReadonly,
    startEditing,
    cancelEditing,
    saveSite,
    updateStatus,
  } = useSiteRecord({
    id,
    slug,
    // Existing sites open in viewing mode; Edit in the header switches to editing.
    initialReadonly: false,
  });

  const goBack = () => {
    router.push(`/${slug}/energy/sites`);
  };

  const hasErrors = Object.keys(formErrors).length > 0;

  return (
    <div className="space-y-6">
      <Breadcrumbs
        items={[
          { label: "Energy" },
          { label: "Sites", href: `/${slug}/energy/sites` },
          { label: isNew ? "New Site" : site.site_no || "Site Details" },
        ]}
      />

      <SiteDetailHeader
        site={site}
        isNew={isNew}
        isEditing={isEditing}
        saving={saving}
        canEdit={!isNew}
        canChangeStatus={!isNew && !isEditing && !saving}
        onStatusChange={updateStatus}
        onEdit={startEditing}
        onSave={() => void saveSite()}
        onCancelEdit={cancelEditing}
        onClose={goBack}
        onOpenTab={setActiveTab}
      />

      <div className="rounded-2xl border border-slate-100 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        {hasErrors && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-400"
          >
            <p className="mb-1 font-semibold">
              Please fix the following before saving:
            </p>
            <ul className="list-disc space-y-0.5 pl-5">
              {Object.entries(formErrors).map(([key, message]) => (
                <li key={key}>{message}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap gap-1 border-b border-slate-200 pb-px dark:border-slate-800">
          {tabs.map((tab) => {
            const hasTabError = Object.keys(formErrors).some(
              (key) => tabOfError(key) === tab.key,
            );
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
                <Icon
                  icon={tab.icon}
                  className={`h-4 w-4 ${active ? "text-emerald-600" : "text-slate-400"}`}
                />
                {tab.label}
                {hasTabError && (
                  <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                )}
              </button>
            );
          })}
        </div>

        <div className="min-h-80 py-2 pt-6">
          {loading ? (
            <div className="flex min-h-64 items-center justify-center gap-3 text-sm text-slate-500">
              <Icon
                icon="svg-spinners:180-ring-with-bg"
                className="text-xl text-emerald-600"
              />
              Loading site details...
            </div>
          ) : (
            <>
              {activeTab === "details" && (
                <SiteDetailsTab
                  site={site}
                  setSiteRec={setSiteRec}
                  errors={formErrors}
                  isReadonly={effectiveReadonly}
                />
              )}

              {activeTab === "service" && (
                <SiteServiceTab
                  site={site}
                  setSiteRec={setSiteRec}
                  errors={formErrors}
                  isReadonly={effectiveReadonly}
                />
              )}

              {activeTab === "payments" && (
                <SitePaymentsTab
                  site={site}
                  setSiteRec={setSiteRec}
                  errors={formErrors}
                  isReadonly={effectiveReadonly}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
