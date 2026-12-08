// app/components/setup/inventory/warehouses/WarehouseRecord.tsx
//
// Warehouse view / create / edit, in the parties record layout: a header card
// (name, code, type, status, default) with summary tiles and actions, themed
// tabs, and a save bar.

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useParams } from "next/navigation";
import { Icon } from "@iconify/react";

import GeneralTab from "./tabs/GeneralTab";
import LocationsTab from "./tabs/LocationsTab";
import ContactsTab from "./tabs/ContactsTab";
import { warehouseTypeMeta } from "./warehouseShared";

import {
  Warehouse,
  WarehouseLocation,
  WarehouseContact,
} from "@/types/warehouse";

type Props = {
  id?: string;
  isReadOnly?: boolean;
};

type TabKey = "general" | "contacts" | "locations";

const initialWarehouseState: Partial<Warehouse> = {
  name: "",
  type: "DISTRIBUTION",
  status: 1,
  is_default: false,
  country: "United Kingdom",
  unit_of_measure: "Pcs",
  cost_frequency: "Weekly",
  e_dispatch_email: false,
};

export default function WarehouseRecord({ id, isReadOnly = false }: Props) {
  const router = useRouter();
  const params = useParams();
  const slug = params?.slug as string;
  const basePath = `/${slug}/setup/inventory/warehouses`;
  const isNew = !id;

  const [warehouse, setWarehouse] = useState<Warehouse | null>(
    id ? null : (initialWarehouseState as Warehouse),
  );
  const [locations, setLocations] = useState<WarehouseLocation[]>([]);
  const [contacts, setContacts] = useState<WarehouseContact[]>([]);

  const [loading, setLoading] = useState(Boolean(id));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<"idle" | "success" | "error">("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>("general");

  useEffect(() => {
    if (!id) return;

    const load = async () => {
      try {
        const [warehouseRes, locationRes, contactRes] = await Promise.all([
          fetch(`/api/setup/warehouses/${id}`).then((r) => r.json()),
          fetch(`/api/setup/warehouses/${id}/locations`).then((r) => r.json()),
          fetch(`/api/setup/warehouses/${id}/contacts`).then((r) => r.json()),
        ]);

        if (!warehouseRes || warehouseRes.error) {
          setLoadError(warehouseRes?.error || "Warehouse not found.");
          return;
        }
        setWarehouse(warehouseRes);
        setLocations(Array.isArray(locationRes) ? locationRes : []);
        setContacts(Array.isArray(contactRes) ? contactRes : []);
      } catch (err) {
        console.error("Error loading warehouse record:", err);
        setLoadError("Could not load this warehouse.");
      } finally {
        setLoading(false);
      }
    };

    load();
  }, [id]);

  const handleSave = async () => {
    if (isReadOnly || !warehouse) return;
    if (!(warehouse.name || "").trim()) {
      setSaveStatus("error");
      setSaveError("Please enter a warehouse name.");
      setActiveTab("general");
      return;
    }

    setSaving(true);
    setSaveStatus("idle");
    setSaveError(null);

    try {
      const url = id ? `/api/setup/warehouses/${id}` : `/api/setup/warehouses`;
      const method = id ? "PUT" : "POST";
      const payload = id
        ? { warehouse, locations, contacts }
        : { ...warehouse, locations, contacts };

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.error || "Save failed");

      setSaveStatus("success");

      if (!id) {
        const createdId = result.id || result.warehouse?.id;
        router.push(createdId ? `${basePath}/${createdId}/edit` : basePath);
        router.refresh();
      } else {
        setTimeout(() => setSaveStatus("idle"), 3000);
      }
    } catch (err) {
      console.error("Failed to save warehouse:", err);
      setSaveStatus("error");
      setSaveError(
        err instanceof Error && err.message !== "Save failed"
          ? err.message
          : "Failed to save the warehouse. Please check the details.",
      );
    } finally {
      setSaving(false);
    }
  };

  /* ---------------- Loading / error ---------------- */
  if (loading || (!warehouse && !loadError)) {
    return (
      <div className="space-y-4">
        <div className="h-28 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800" />
        <div className="h-96 animate-pulse rounded-2xl bg-slate-200/50 dark:bg-slate-800/70" />
      </div>
    );
  }

  if (loadError || !warehouse) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-red-200 bg-red-50/60 p-10 text-center text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
        <Icon icon="tabler:alert-triangle" className="h-8 w-8" />
        {loadError || "Warehouse not found."}
        <Link href={basePath} className="rounded-lg bg-emerald-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-900">
          Back to warehouses
        </Link>
      </div>
    );
  }

  const meta = warehouseTypeMeta(warehouse.type);
  const active = Number(warehouse.status) === 1;
  const address = [warehouse.address_line_1, warehouse.city, warehouse.postcode, warehouse.country]
    .filter(Boolean)
    .join(", ");
  const primaryLocation =
    locations.find((l) => l.id === warehouse.primary_location_id)?.title ||
    locations.find((l) => l.is_primary)?.title ||
    null;

  const toggleStatus = () => {
    if (isReadOnly) return;
    setWarehouse((prev) => (prev ? { ...prev, status: Number(prev.status) === 1 ? 0 : 1 } : prev));
  };

  const tiles = [
    { label: "Storage Locations", value: String(locations.length), icon: "tabler:stack-2", tone: "border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/60 dark:bg-emerald-950/20", iconTone: "text-emerald-800 dark:text-emerald-300", onClick: () => setActiveTab("locations") },
    { label: "Contacts", value: String(contacts.length + (warehouse.contact_person ? 1 : 0)), icon: "tabler:address-book", tone: "border-sky-200/80 bg-sky-50/40 dark:border-sky-900/60 dark:bg-sky-950/20", iconTone: "text-sky-700 dark:text-sky-300", onClick: () => setActiveTab("contacts") },
    { label: "Primary Location", value: primaryLocation || "—", icon: "tabler:map-pin-check", tone: "border-violet-200/80 bg-violet-50/40 dark:border-violet-900/60 dark:bg-violet-950/20", iconTone: "text-violet-700 dark:text-violet-300", onClick: () => setActiveTab("general") },
  ];

  const TABS: { key: TabKey; label: string; icon: string; count?: number }[] = [
    { key: "general", label: "General", icon: "tabler:info-circle" },
    { key: "contacts", label: "Other Contacts", icon: "tabler:users", count: contacts.length },
    { key: "locations", label: "Storage Locations", icon: "tabler:stack-2", count: locations.length },
  ];

  const primaryBtn =
    "inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:opacity-60";
  const outlineBtn =
    "inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";

  return (
    <div className="space-y-4">
      {/* ---------------- Header card ---------------- */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex flex-col gap-4 px-5 py-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/50">
              <Icon icon={meta.icon} className="text-3xl text-emerald-700 dark:text-emerald-400" />
            </div>

            <div className="min-w-0">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h1 className="truncate text-xl font-bold text-slate-950 dark:text-white" title={warehouse.name}>
                  {warehouse.name || (isNew ? "New warehouse" : "Unnamed warehouse")}
                </h1>
                <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${meta.badge}`}>
                  <Icon icon={meta.icon} className="h-3.5 w-3.5" />
                  {meta.label}
                </span>
                {warehouse.is_default && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                    <Icon icon="tabler:star-filled" className="h-3 w-3" />
                    Default
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono font-semibold">{warehouse.code || (isNew ? "Auto-numbered" : "—")}</span>
                {address && (
                  <span className="inline-flex items-center gap-1">
                    <Icon icon="tabler:map-pin" className="h-3.5 w-3.5" />
                    {address}
                  </span>
                )}
              </div>
            </div>

            {/* Status (click to toggle in edit mode; saved with Save) */}
            <button
              type="button"
              onClick={toggleStatus}
              disabled={isReadOnly}
              title={isReadOnly ? undefined : active ? "Click to set inactive" : "Click to set active"}
              className={`ml-1 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-all disabled:cursor-default ${
                active
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400"
                  : "border-slate-300 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
              } ${isReadOnly ? "" : "hover:shadow-sm"}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${active ? "bg-emerald-500" : "bg-slate-400"}`} />
              {active ? "Active" : "Inactive"}
              {!isReadOnly && <Icon icon="tabler:switch-horizontal" className="h-3 w-3 opacity-60" />}
            </button>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <Link href={basePath} className={outlineBtn}>
              <Icon icon="tabler:arrow-left" className="h-4 w-4" />
              Back
            </Link>
            {isReadOnly && id ? (
              <Link href={`${basePath}/${id}/edit`} className={primaryBtn}>
                <Icon icon="tabler:edit" className="h-4 w-4" />
                Edit
              </Link>
            ) : (
              <>
                {id && (
                  <Link href={`${basePath}/${id}`} className={outlineBtn}>
                    <Icon icon="tabler:eye" className="h-4 w-4" />
                    View
                  </Link>
                )}
                <button type="button" onClick={handleSave} disabled={saving} className={primaryBtn}>
                  <Icon
                    icon={saving ? "tabler:loader-2" : "tabler:device-floppy"}
                    className={`h-4 w-4 ${saving ? "animate-spin" : ""}`}
                  />
                  {saving ? "Saving…" : isNew ? "Create Warehouse" : "Save"}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Summary tiles */}
        {!isNew && (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-200/80 px-5 py-3 dark:border-slate-800 sm:grid-cols-3">
            {tiles.map((tile) => (
              <button
                key={tile.label}
                type="button"
                onClick={tile.onClick}
                className={`group/tile flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all hover:-translate-y-px hover:border-emerald-400 hover:shadow-md ${tile.tone}`}
              >
                <Icon icon={tile.icon} className={`text-3xl ${tile.iconTone}`} />
                <div className="min-w-0">
                  <p className="truncate text-[11px] text-black dark:text-slate-400">{tile.label}</p>
                  <p className="truncate text-sm font-bold tabular-nums text-black dark:text-slate-100">{tile.value}</p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Save feedback */}
      {saveStatus === "success" && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <Icon icon="tabler:circle-check" className="h-4 w-4" />
          Warehouse saved successfully.
        </div>
      )}
      {saveStatus === "error" && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          <Icon icon="tabler:alert-circle" className="h-4 w-4" />
          {saveError || "Failed to save the warehouse."}
        </div>
      )}

      {/* ---------------- Tabs ---------------- */}
      <div className="rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-[#11161D]">
        <div className="flex flex-wrap gap-1 border-b border-slate-200/90 px-3 pt-2 dark:border-slate-800">
          {TABS.map((tab) => {
            const isActive = activeTab === tab.key;
            const disabled = isNew && tab.key !== "general";
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => !disabled && setActiveTab(tab.key)}
                disabled={disabled}
                title={disabled ? "Available once the warehouse is created" : undefined}
                className={`-mb-px flex items-center gap-2 whitespace-nowrap rounded-t-xl border-b-[3px] px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  isActive
                    ? "border-emerald-600 bg-emerald-50/80 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/30 dark:text-emerald-300"
                    : "border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
                }`}
              >
                <span
                  className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                    isActive
                      ? "bg-emerald-600 text-white shadow-sm"
                      : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  <Icon icon={tab.icon} className="h-4 w-4" />
                </span>
                {tab.label}
                {typeof tab.count === "number" && !isNew && (
                  <span className={`rounded-full px-1.5 text-[11px] tabular-nums ${isActive ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}`}>
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {isNew && (
          <div className="mx-4 mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-[12px] text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
            <Icon icon="tabler:info-circle" className="shrink-0 text-base" />
            Other contacts and storage locations become available once the warehouse is created.
          </div>
        )}

        <div className="p-4">
          {activeTab === "general" && (
            <GeneralTab
              warehouse={warehouse}
              setWarehouse={(val) =>
                setWarehouse((prev) =>
                  typeof val === "function" ? (val as (p: Warehouse) => Warehouse)(prev as Warehouse) : val,
                )
              }
              locations={locations}
              isReadOnly={isReadOnly}
            />
          )}
          {activeTab === "contacts" && (
            <ContactsTab
              warehouseId={id || ""}
              contacts={contacts}
              setContacts={setContacts}
              isReadOnly={isReadOnly}
            />
          )}
          {activeTab === "locations" && (
            <LocationsTab
              warehouseId={id || ""}
              locations={locations}
              setLocations={setLocations}
              isReadOnly={isReadOnly}
            />
          )}
        </div>

        {/* Save bar */}
        {!isReadOnly && (
          <div className="flex items-center justify-end gap-2 rounded-b-2xl border-t border-slate-200/90 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/50">
            <Link href={id ? `${basePath}/${id}` : basePath} className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              Cancel
            </Link>
            <button type="button" onClick={handleSave} disabled={saving} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-800 px-4 text-sm font-semibold text-white shadow-sm hover:bg-emerald-900 disabled:opacity-60">
              <Icon icon={saving ? "tabler:loader-2" : "tabler:device-floppy"} className={`h-4 w-4 ${saving ? "animate-spin" : ""}`} />
              {saving ? "Saving…" : isNew ? "Create Warehouse" : "Save Changes"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
